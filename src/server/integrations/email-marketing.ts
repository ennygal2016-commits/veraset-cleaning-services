/**
 * Mailchimp (Marketing API v3) and Brevo (v3) audience sync. We only ever push contacts who have
 * given express consent (subscribed) and every unsubscribe (so the provider suppresses them too);
 * the provider then sends the campaign. Keys: MAILCHIMP_API_KEY ("…-us21" → data centre) +
 * MAILCHIMP_LIST_ID; BREVO_API_KEY + BREVO_LIST_ID.
 */
import "server-only";

import { createHash } from "node:crypto";

import { env } from "@/env";

export type AudienceMember = { email: string; firstName?: string | null; lastName?: string | null };
export type MarketingProvider = "MAILCHIMP" | "BREVO";

export const providerConfigured = (p: MarketingProvider) =>
  p === "MAILCHIMP"
    ? Boolean(env.MAILCHIMP_API_KEY && env.MAILCHIMP_LIST_ID)
    : Boolean(env.BREVO_API_KEY && env.BREVO_LIST_ID);

// ─── Mailchimp ───────────────────────────────────────────────────────────────────
function mailchimpBase() {
  const key = env.MAILCHIMP_API_KEY ?? "";
  const dc = key.split("-")[1];
  if (!key || !dc) throw new Error("MAILCHIMP_API_KEY is not set (expected …-us21)");
  return {
    url: `https://${dc}.api.mailchimp.com/3.0`,
    auth: `Basic ${Buffer.from(`brightnest:${key}`).toString("base64")}`,
  };
}

const subscriberHash = (email: string) =>
  createHash("md5").update(email.trim().toLowerCase()).digest("hex");

async function mc(path: string, init: { method: string; body?: unknown }) {
  const { url, auth } = mailchimpBase();
  const res = await fetch(`${url}${path}`, {
    method: init.method,
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  if (!res.ok)
    throw new Error(
      `Mailchimp ${init.method} ${path.split("/").slice(0, 4).join("/")} → ${res.status}`,
    );
  return res.status === 204 ? null : res.json().catch(() => null);
}

/** Upserts subscribed members (status_if_new) and tags them with `tag`. Returns members synced. */
export async function mailchimpSync(members: AudienceMember[], tag: string): Promise<number> {
  const list = env.MAILCHIMP_LIST_ID!;
  let n = 0;
  for (const m of members) {
    const hash = subscriberHash(m.email);
    await mc(`/lists/${list}/members/${hash}`, {
      method: "PUT",
      body: {
        email_address: m.email,
        status_if_new: "subscribed",
        status: "subscribed",
        merge_fields: { FNAME: m.firstName ?? "", LNAME: m.lastName ?? "" },
      },
    });
    await mc(`/lists/${list}/members/${hash}/tags`, {
      method: "POST",
      body: { tags: [{ name: tag, status: "active" }] },
    });
    n++;
  }
  return n;
}

export async function mailchimpUnsubscribe(email: string) {
  await mc(`/lists/${env.MAILCHIMP_LIST_ID}/members/${subscriberHash(email)}`, {
    method: "PUT",
    body: { email_address: email, status_if_new: "unsubscribed", status: "unsubscribed" },
  });
}

// ─── Brevo ───────────────────────────────────────────────────────────────────────
async function brevo(path: string, init: { method: string; body?: unknown }) {
  if (!env.BREVO_API_KEY) throw new Error("BREVO_API_KEY is not set");
  const res = await fetch(`https://api.brevo.com/v3${path}`, {
    method: init.method,
    headers: {
      "api-key": env.BREVO_API_KEY,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  if (!res.ok)
    throw new Error(
      `Brevo ${init.method} ${path.split("/").slice(0, 3).join("/")} → ${res.status}`,
    );
  return res.status === 204 ? null : res.json().catch(() => null);
}

/** Adds the members to BREVO_LIST_ID (created or updated, never re-subscribing a blacklisted address). */
export async function brevoSync(members: AudienceMember[]): Promise<number> {
  const listId = Number(env.BREVO_LIST_ID);
  for (const m of members) {
    await brevo("/contacts", {
      method: "POST",
      body: {
        email: m.email,
        attributes: { FIRSTNAME: m.firstName ?? "", LASTNAME: m.lastName ?? "" },
        listIds: [listId],
        updateEnabled: true,
      },
    });
  }
  return members.length;
}

export async function brevoUnsubscribe(email: string) {
  await brevo(`/contacts/${encodeURIComponent(email)}`, {
    method: "PUT",
    body: { emailBlacklisted: true },
  });
}
