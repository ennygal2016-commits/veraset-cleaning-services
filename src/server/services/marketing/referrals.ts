/**
 * Referral programme. Each client has a code (/book?ref=CODE). A brand-new client who books with it
 * gets a PENDING Referral. When the friend's first clean is completed AND paid (invoice.paid hook,
 * plus an hourly sweep), fraud checks run (self, same address, same card fingerprint, same email/phone);
 * clean → both clients get account credit (CN credit notes, Setting "referrals") and REWARDED;
 * a hit → FLAGGED for the office (approve = same award, or reject). Awards are claimed with a guarded
 * status update, so the hook, the sweep and the office can never pay twice.
 */
import "server-only";

import { randomBytes } from "node:crypto";

import type { Prisma } from "@prisma/client";

import { env } from "@/env";
import { creditNoteNumber, splitInclusive } from "@/lib/billing/invoice-math";
import {
  referralFraudFlags,
  FRAUD_LABEL,
  type FraudFlag,
  type ReferralParty,
} from "@/lib/marketing/rules";
import { formatCents } from "@/lib/money";
import { db } from "@/server/db";
import { stripe, stripeConfigured } from "@/server/integrations/stripe";
import { queueSync } from "@/server/services/accounting/sync-queue";
import { logAudit } from "@/server/services/audit";
import { nextSequence } from "@/server/services/billing/settings";

type Tx = Prisma.TransactionClient;
type Actor = { id: string } | null;

export async function referralSettings(tx: Tx | typeof db = db) {
  const v = ((await tx.setting.findUnique({ where: { key: "referrals" } }))?.value ?? {}) as {
    rewardCents?: number;
    refereeDiscountCents?: number;
    refereeRewardCents?: number;
    enabled?: boolean;
  };
  return {
    enabled: v.enabled !== false,
    rewardCents: v.rewardCents ?? 2500,
    refereeRewardCents: v.refereeRewardCents ?? v.refereeDiscountCents ?? 2500,
  };
}

const newCode = () => `BN-${randomBytes(4).toString("hex").toUpperCase()}`;

/** The client's referral code (created on first use). */
export async function ensureReferralCode(clientId: string): Promise<string> {
  const c = await db.client.findUniqueOrThrow({
    where: { id: clientId },
    select: { referralCode: true },
  });
  if (c.referralCode) return c.referralCode;
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    const { count } = await db.client
      .updateMany({ where: { id: clientId, referralCode: null }, data: { referralCode: code } })
      .catch(() => ({ count: 0 }));
    if (count) return code;
    const again = await db.client.findUniqueOrThrow({
      where: { id: clientId },
      select: { referralCode: true },
    });
    if (again.referralCode) return again.referralCode;
  }
  throw new Error("Could not allocate a referral code");
}

export const referralUrl = (code: string) =>
  new URL(`/book?ref=${encodeURIComponent(code)}`, env.NEXT_PUBLIC_APP_URL).toString();

/** Booking-time: record that a NEW client came from `code`. Silent no-op for unknown codes, existing clients, self-referrals. */
export async function attachReferral(
  tx: Tx,
  input: { code?: string | null; refereeClientId: string; isNewClient: boolean; email: string },
) {
  const code = input.code?.trim().toUpperCase();
  if (!code || !input.isNewClient) return null;
  const referrer = await tx.client.findFirst({
    where: { referralCode: code, deletedAt: null },
    select: { id: true, status: true },
  });
  if (!referrer || referrer.id === input.refereeClientId || referrer.status === "BLACKLISTED")
    return null;
  if (await tx.referral.findFirst({ where: { referredClientId: input.refereeClientId } }))
    return null;
  const settings = await referralSettings(tx);
  if (!settings.enabled) return null;
  const r = await tx.referral.create({
    data: {
      code: `${code}-${randomBytes(3).toString("hex").toUpperCase()}`,
      referrerClientId: referrer.id,
      referredClientId: input.refereeClientId,
      referredEmail: input.email.toLowerCase(),
      status: "PENDING",
      rewardCents: settings.rewardCents,
      refereeRewardCents: settings.refereeRewardCents,
    },
  });
  await logAudit(
    {
      actor: null,
      action: "CREATE",
      entity: "Referral",
      entityId: r.id,
      after: { referrerClientId: referrer.id, referredClientId: input.refereeClientId },
    },
    tx,
  );
  return r.id;
}

async function cardFingerprints(customerId: string | null): Promise<string[]> {
  if (!customerId || !stripeConfigured()) return [];
  try {
    const list = await stripe().paymentMethods.list({
      customer: customerId,
      type: "card",
      limit: 20,
    });
    return list.data.map((pm) => pm.card?.fingerprint).filter((f): f is string => Boolean(f));
  } catch (err) {
    console.warn("[referrals] card lookup failed:", (err as Error).message);
    return [];
  }
}

async function party(clientId: string): Promise<ReferralParty> {
  const c = await db.client.findUniqueOrThrow({
    where: { id: clientId },
    select: {
      email: true,
      phone: true,
      stripeCustomerId: true,
      properties: { where: { deletedAt: null }, select: { line1: true, postalCode: true } },
      contacts: { where: { deletedAt: null }, select: { email: true, phone: true } },
    },
  });
  return {
    clientId,
    addresses: c.properties.map((p) => ({ line1: p.line1, postalCode: p.postalCode })),
    emails: [c.email, ...c.contacts.map((x) => x.email)].filter((x): x is string => Boolean(x)),
    phones: [c.phone, ...c.contacts.map((x) => x.phone)].filter((x): x is string => Boolean(x)),
    cards: await cardFingerprints(c.stripeCustomerId),
  };
}

/** Did the friend complete and pay for a clean? (At least one PAID job, i.e. completed → invoiced → paid.) */
const hasPaidClean = async (clientId: string) =>
  (await db.job.count({ where: { clientId, status: "PAID", deletedAt: null } })) > 0;

export type QualifyOutcome = "none" | "not_yet" | "rewarded" | "flagged" | "already";

/** Runs after a client's invoice is paid. Idempotent. */
export async function qualifyReferral(
  refereeClientId: string,
  opts: { invoiceId?: string; now?: Date } = {},
): Promise<QualifyOutcome> {
  const ref = await db.referral.findFirst({
    where: { referredClientId: refereeClientId },
    include: {
      referrer: { select: { displayName: true } },
      referred: { select: { displayName: true } },
    },
  });
  if (!ref) return "none";
  if (ref.status !== "PENDING") return "already";
  if (!(await hasPaidClean(refereeClientId))) return "not_yet";
  const flags = referralFraudFlags(await party(ref.referrerClientId), await party(refereeClientId));
  if (flags.length) {
    const { count } = await db.referral.updateMany({
      where: { id: ref.id, status: "PENDING" },
      data: {
        status: "FLAGGED",
        fraudFlags: flags,
        qualifyingInvoiceId: opts.invoiceId ?? null,
        qualifiedAt: opts.now ?? new Date(),
      },
    });
    if (!count) return "already";
    await logAudit({
      actor: null,
      action: "UPDATE",
      entity: "Referral",
      entityId: ref.id,
      after: { status: "FLAGGED", fraudFlags: flags },
    });
    const { notify } = await import("@/server/services/notify/engine");
    await notify(
      "office.referral_flagged",
      { office: "referrals.manage" },
      {
        referral: {
          referrer: ref.referrer.displayName,
          referee: ref.referred?.displayName ?? ref.referredEmail,
          flags: flags.map((f) => FRAUD_LABEL[f]).join("; "),
          url: `${env.NEXT_PUBLIC_APP_URL}/admin/marketing/referrals?status=FLAGGED`,
        },
      },
      {
        entity: { type: "Referral", id: ref.id },
        dedupe: `referral-flagged-${ref.id}`,
        href: "/admin/marketing/referrals?status=FLAGGED",
      },
    ).catch(() => undefined);
    return "flagged";
  }
  return (await award(ref.id, null, {
    from: ["PENDING"],
    invoiceId: opts.invoiceId,
    now: opts.now,
  }))
    ? "rewarded"
    : "already";
}

async function creditAccount(
  tx: Tx,
  clientId: string,
  amountCents: number,
  reason: string,
  now: Date,
  actor: Actor,
) {
  const cn = await tx.creditNote.create({
    data: {
      number: creditNoteNumber(await nextSequence(tx, "credit_note")),
      clientId,
      invoiceId: null,
      ...splitInclusive(amountCents, 1300),
      reason,
      status: "ISSUED",
      createdById: actor?.id ?? null,
      createdAt: now,
    },
  });
  await tx.client.update({
    where: { id: clientId },
    data: { creditBalanceCents: { increment: amountCents } },
  });
  await logAudit(
    {
      actor,
      action: "CREATE",
      entity: "CreditNote",
      entityId: cn.id,
      after: { number: cn.number, amountCents, target: "account", reason },
    },
    tx,
  );
  return cn.id;
}

/** Issue both credits and mark REWARDED (guarded: only from the given statuses). */
async function award(
  referralId: string,
  actor: Actor,
  opts: { from: ("PENDING" | "FLAGGED")[]; invoiceId?: string; now?: Date; note?: string },
): Promise<boolean> {
  const now = opts.now ?? new Date();
  const out = await db.$transaction(async (tx) => {
    const ref = await tx.referral.findUniqueOrThrow({
      where: { id: referralId },
      include: {
        referrer: { select: { displayName: true } },
        referred: { select: { displayName: true } },
      },
    });
    const { count } = await tx.referral.updateMany({
      where: { id: referralId, status: { in: opts.from } },
      data: {
        status: "REWARDED",
        rewardedAt: now,
        qualifiedAt: ref.qualifiedAt ?? now,
        qualifyingInvoiceId: ref.qualifyingInvoiceId ?? opts.invoiceId ?? null,
        reviewedById: actor?.id ?? null,
        note: opts.note ?? ref.note,
      },
    });
    if (!count || !ref.referredClientId) return null;
    const friend = ref.referred?.displayName ?? "your friend";
    const a =
      ref.rewardCents > 0
        ? await creditAccount(
            tx,
            ref.referrerClientId,
            ref.rewardCents,
            `Referral reward: ${friend}`,
            now,
            actor,
          )
        : null;
    const b =
      ref.refereeRewardCents > 0
        ? await creditAccount(
            tx,
            ref.referredClientId,
            ref.refereeRewardCents,
            `Referral welcome credit (referred by ${ref.referrer.displayName})`,
            now,
            actor,
          )
        : null;
    await tx.referral.update({
      where: { id: referralId },
      data: { referrerCreditNoteId: a, refereeCreditNoteId: b },
    });
    await logAudit(
      {
        actor,
        action: "UPDATE",
        entity: "Referral",
        entityId: referralId,
        after: { status: "REWARDED", referrerCreditNoteId: a, refereeCreditNoteId: b },
      },
      tx,
    );
    return { ref, a, b, friend };
  });
  if (!out) return false;
  for (const id of [out.a, out.b]) if (id) await queueSync("CreditNote", id);
  const { notify } = await import("@/server/services/notify/engine");
  const send = (clientId: string, cents: number, reason: string) =>
    notify(
      "referral.rewarded",
      { client: clientId },
      { referral: { amount: formatCents(cents), reason } },
      {
        entity: { type: "Referral", id: referralId },
        dedupe: `referral-${referralId}-${clientId}`,
      },
    ).catch(() => undefined);
  if (out.a)
    await send(
      out.ref.referrerClientId,
      out.ref.rewardCents,
      `${out.friend.split(" ")[0]} just had their first clean with us — thank you for the referral.`,
    );
  if (out.b && out.ref.referredClientId)
    await send(
      out.ref.referredClientId,
      out.ref.refereeRewardCents,
      "Welcome to Brightnest! Thanks for joining through a friend's referral.",
    );
  return true;
}

export async function approveReferral(actor: { id: string }, id: string, note: string) {
  if (note.trim().length < 3)
    return { ok: false as const, error: "Say why you're approving it despite the flag." };
  const ok = await award(id, actor, { from: ["FLAGGED"], note: note.trim().slice(0, 300) });
  return ok
    ? { ok: true as const }
    : { ok: false as const, error: "Only flagged referrals can be approved." };
}

export async function rejectReferral(actor: { id: string }, id: string, note: string) {
  if (note.trim().length < 3) return { ok: false as const, error: "Give a reason." };
  const { count } = await db.referral.updateMany({
    where: { id, status: { in: ["PENDING", "FLAGGED"] } },
    data: { status: "REJECTED", reviewedById: actor.id, note: note.trim().slice(0, 300) },
  });
  if (!count) return { ok: false as const, error: "That referral was already decided." };
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "Referral",
    entityId: id,
    after: { status: "REJECTED" },
    reason: note,
  });
  return { ok: true as const };
}

/** Hourly safety net: pending referrals whose friend has since paid. */
export async function sweepReferrals(now = new Date()) {
  const pending = await db.referral.findMany({
    where: { status: "PENDING", referredClientId: { not: null } },
    select: { referredClientId: true },
    take: 200,
  });
  let rewarded = 0;
  for (const p of pending)
    if ((await qualifyReferral(p.referredClientId!, { now })) === "rewarded") rewarded++;
  return { checked: pending.length, rewarded };
}

export type ReferralRow = Awaited<ReturnType<typeof listReferrals>>[number];

export async function listReferrals(status?: string) {
  const valid = ["PENDING", "FLAGGED", "REWARDED", "REJECTED", "QUALIFIED", "EXPIRED"];
  return db.referral.findMany({
    where: status && valid.includes(status) ? { status: status as "PENDING" } : {},
    include: {
      referrer: { select: { id: true, displayName: true } },
      referred: { select: { id: true, displayName: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}

export const fraudLabels = (flags: string[]) => flags.map((f) => FRAUD_LABEL[f as FraudFlag] ?? f);
