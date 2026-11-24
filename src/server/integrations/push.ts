/**
 * Web Push (VAPID) to a user's installed staff app / browsers. Best-effort: without VAPID keys
 * nothing is sent; expired subscriptions (404/410) are removed.
 */
import "server-only";

import { env } from "@/env";
import { db } from "@/server/db";

export type PushPayload = { title: string; body: string; url?: string; tag?: string };

let configured: boolean | null = null;
async function client() {
  const webpush = (await import("web-push")).default;
  if (configured === null) {
    configured = Boolean(env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
    if (configured)
      webpush.setVapidDetails(
        env.VAPID_SUBJECT,
        env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
        env.VAPID_PRIVATE_KEY!,
      );
  }
  return configured ? webpush : null;
}

export async function sendPush(userId: string, payload: PushPayload): Promise<number> {
  try {
    const subs = await db.pushSubscription.findMany({ where: { userId } });
    if (!subs.length) return 0;
    const webpush = await client();
    if (!webpush) return 0;
    const body = JSON.stringify({
      title: payload.title.slice(0, 120),
      body: payload.body.slice(0, 300),
      url: payload.url ?? "/staff",
      tag: payload.tag,
    });
    let sent = 0;
    for (const s of subs) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          body,
          { TTL: 3600 },
        );
        await db.pushSubscription.update({ where: { id: s.id }, data: { lastUsedAt: new Date() } });
        sent++;
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410)
          await db.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
        else console.error("[push] send failed", code ?? (err as Error).message);
      }
    }
    return sent;
  } catch (err) {
    console.error("[push] failed:", (err as Error).message);
    return 0;
  }
}

/** Save (or move to this user) a browser's push subscription. */
export async function saveSubscription(
  userId: string,
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
  userAgent?: string | null,
) {
  await db.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    create: {
      userId,
      endpoint: sub.endpoint,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      userAgent: userAgent?.slice(0, 300) ?? null,
    },
    update: {
      userId,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      userAgent: userAgent?.slice(0, 300) ?? null,
    },
  });
}

export async function removeSubscription(userId: string, endpoint: string) {
  await db.pushSubscription.deleteMany({ where: { userId, endpoint } });
}
