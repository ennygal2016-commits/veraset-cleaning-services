/**
 * Phase 18 against the real database: a city page published from the CMS goes live; a referral
 * pays both sides only after the friend's first completed AND paid clean (and a same-address
 * referral is flagged instead); an unsubscribed client is excluded from a campaign (also mid-send);
 * Google review requests are capped at one per 90 days; a gift card bought online is redeemed when
 * the visit is invoiced. Stripe and the queue are mocked.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { addDaysUtc } from "@/lib/billing/invoice-math";
import { db } from "@/server/db";
import { OUTBOX_DIR } from "@/server/integrations/email";
import { applyTransition } from "@/server/services/jobs/status";
import { torontoMinuteToUtc, torontoYmd } from "@/server/services/pricing-time";
import { deleteBillingFor } from "@/test/billing-cleanup";

const stripeState = vi.hoisted(() => ({ on: false, cards: {} as Record<string, string[]> }));
vi.mock("@/server/integrations/stripe", () => ({
  stripeConfigured: () => stripeState.on,
  cardlessBookingAllowed: () => !stripeState.on,
  stripe: () => ({
    paymentMethods: {
      list: vi.fn(async ({ customer }: { customer: string }) => ({
        data: (stripeState.cards[customer] ?? []).map((f) => ({ card: { fingerprint: f } })),
      })),
    },
  }),
}));
vi.mock("@/server/jobs/queues", async (orig) => ({
  ...(await orig<typeof import("@/server/jobs/queues")>()),
  enqueue: vi.fn(async () => ({ id: "x" })),
}));

const { saveCity } = await import("./cms");
const { getCity } = await import("@/server/services/content/community");
const { attachReferral, qualifyReferral } = await import("./referrals");
const { billJob } = await import("@/server/services/billing/invoices");
const { recordManualPayment } = await import("@/server/services/billing/payments");
const { launchCampaign, deliverCampaign } = await import("./campaigns");
const { setMarketingEmailConsent, unsubscribe, unsubscribeToken } = await import("./consent");
const { requestGoogleReview } = await import("./reviews");
const { startGiftCardPurchase, checkGiftCard } = await import("./gift-cards");

const tag = `mkt${Date.now()}`;
let office: { id: string };
let serviceId: string;
const clientIds: string[] = [];
const jobIds: string[] = [];
const cityIds: string[] = [];
const campaignIds: string[] = [];
const giftIds: string[] = [];

async function makeClient(o: { line1?: string; consent?: boolean; stripe?: string } = {}) {
  const n = clientIds.length;
  const email = `c${n}.${tag}@example.com`;
  const c = await db.client.create({
    data: {
      displayName: `Mkt ${tag} ${n}`,
      email,
      tags: [tag],
      stripeCustomerId: o.stripe ?? null,
      contacts: { create: { firstName: `Pat${n}`, email, isPrimary: true, isBilling: true } },
      properties: {
        create: {
          label: tag,
          line1: o.line1 ?? `${n + 10} ${tag} Ave`,
          city: "Sudbury",
          postalCode: "P3A 1A1",
          fsa: "P3A",
        },
      },
    },
    include: { properties: true, contacts: true },
  });
  clientIds.push(c.id);
  if (o.consent)
    await setMarketingEmailConsent({
      email,
      granted: true,
      source: "test",
      contactId: c.contacts[0]!.id,
      clientId: c.id,
    });
  return c;
}

async function completedJob(
  client: Awaited<ReturnType<typeof makeClient>>,
  daysAgo = 0,
  extra: { giftCardId?: string } = {},
) {
  const ymd = addDaysUtc(torontoYmd(new Date()), -daysAgo);
  const start = torontoMinuteToUtc(ymd, 9 * 60);
  const job = await db.job.create({
    data: {
      clientId: client.id,
      propertyId: client.properties[0]!.id,
      serviceId,
      status: "IN_PROGRESS",
      serviceDate: new Date(`${ymd}T00:00:00Z`),
      windowStart: start,
      windowEnd: new Date(start.getTime() + 7_200_000),
      estimatedMinutes: 120,
      subtotalCents: 15000,
      taxCents: 1950,
      totalCents: 16950,
      pricingSnapshot: { source: tag },
      ...extra,
    },
  });
  jobIds.push(job.id);
  await db.$transaction((tx) => applyTransition(tx, job.id, "COMPLETED", { kind: "system" }, {}));
  return job;
}

async function payFor(jobId: string) {
  const r = await billJob(jobId);
  const inv = await db.invoice.findUniqueOrThrow({ where: { id: r.invoiceId! } });
  const due = inv.totalCents - inv.amountPaidCents - inv.creditedCents;
  if (due > 0)
    expect(
      (
        await recordManualPayment(office, {
          invoiceId: inv.id,
          method: "INTERAC",
          amountCents: due,
          reference: tag,
        })
      ).ok,
    ).toBe(true);
  return inv.id;
}

beforeAll(async () => {
  office = await db.user.findFirstOrThrow({
    where: { roles: { some: { role: { key: "OWNER" } } } },
    select: { id: true },
  });
  serviceId = (await db.service.findFirstOrThrow({ where: { slug: "regular-cleaning" } })).id;
});

afterAll(async () => {
  await deleteBillingFor({ jobIds, clientIds });
  await db.campaignRecipient.deleteMany({ where: { campaignId: { in: campaignIds } } });
  await db.campaign.deleteMany({ where: { id: { in: campaignIds } } });
  await db.referral.deleteMany({
    where: {
      OR: [{ referrerClientId: { in: clientIds } }, { referredClientId: { in: clientIds } }],
    },
  });
  await db.reviewRequest.deleteMany({ where: { clientId: { in: clientIds } } });
  await db.notification.deleteMany({ where: { clientId: { in: clientIds } } });
  await db.job.deleteMany({ where: { id: { in: jobIds } } });
  await db.giftCard.deleteMany({ where: { id: { in: giftIds } } });
  await db.consentRecord.deleteMany({ where: { clientId: { in: clientIds } } });
  await db.consentRecord.deleteMany({ where: { email: { contains: tag } } });
  await db.client.deleteMany({ where: { id: { in: clientIds } } });
  await db.city.deleteMany({ where: { id: { in: cityIds } } });
  await db.$disconnect();
});

describe("CMS: city page", () => {
  it("a draft city page is not public; publishing makes it live", async () => {
    const slug = `ajax-${tag}`;
    const draft = await saveCity(office, {
      name: `Ajax ${tag}`,
      slug,
      intro: "House cleaning in Ajax.",
      neighbourhoods: ["Pickering Village"],
      body: [{ type: "paragraph", text: "We clean **all** of Ajax." }],
      action: "draft",
    });
    expect(draft).toMatchObject({ ok: true, status: "DRAFT" });
    if (!draft.ok) return;
    cityIds.push(draft.id);
    expect(await getCity(slug)).toBeNull();
    const pub = await saveCity(office, {
      id: draft.id,
      name: `Ajax ${tag}`,
      slug,
      intro: "House cleaning in Ajax.",
      neighbourhoods: ["Pickering Village"],
      body: [{ type: "paragraph", text: "We clean **all** of Ajax." }],
      action: "publish",
    });
    expect(pub).toMatchObject({ ok: true, status: "PUBLISHED" });
    const live = await getCity(slug);
    expect(live?.name).toBe(`Ajax ${tag}`);
    expect(live?.body).toEqual([{ type: "paragraph", text: "We clean **all** of Ajax." }]);
    expect(await db.auditLog.count({ where: { entityType: "City", entityId: draft.id } })).toBe(2);
  });
  it("rejects invalid content and duplicate slugs", async () => {
    expect(
      (
        await saveCity(office, {
          name: "X Town",
          slug: "x",
          body: [{ type: "image", src: "https://evil.example/a.png" }],
          action: "draft",
        })
      ).ok,
    ).toBe(false);
    expect(
      await saveCity(office, { name: "Dup", slug: `ajax-${tag}`, body: [], action: "draft" }),
    ).toMatchObject({ ok: false, field: "slug" });
  });
});

describe("referrals", () => {
  it("credits both sides only after the friend's first completed and paid clean", async () => {
    const referrer = await makeClient();
    await db.client.update({
      where: { id: referrer.id },
      data: { referralCode: `R-${tag}`.toUpperCase() },
    });
    const friend = await makeClient();
    const refId = await db.$transaction((tx) =>
      attachReferral(tx, {
        code: `r-${tag}`,
        refereeClientId: friend.id,
        isNewClient: true,
        email: friend.email!,
      }),
    );
    expect(refId).toBeTruthy();
    // Existing clients and self-referrals don't count
    expect(
      await db.$transaction((tx) =>
        attachReferral(tx, {
          code: `R-${tag}`,
          refereeClientId: referrer.id,
          isNewClient: true,
          email: "x@example.com",
        }),
      ),
    ).toBeNull();

    const job = await completedJob(friend);
    expect(await qualifyReferral(friend.id)).toBe("not_yet"); // completed but not paid
    await billJob(job.id);
    expect((await db.referral.findUniqueOrThrow({ where: { id: refId! } })).status).toBe("PENDING");

    await payFor(job.id); // invoice.paid hook → qualifyReferral
    const ref = await db.referral.findUniqueOrThrow({ where: { id: refId! } });
    expect(ref.status).toBe("REWARDED");
    expect(ref.referrerCreditNoteId && ref.refereeCreditNoteId).toBeTruthy();
    const [a, b] = await Promise.all([
      db.client.findUniqueOrThrow({ where: { id: referrer.id } }),
      db.client.findUniqueOrThrow({ where: { id: friend.id } }),
    ]);
    expect(a.creditBalanceCents).toBe(2500);
    expect(b.creditBalanceCents).toBe(2500);
    expect(await qualifyReferral(friend.id)).toBe("already"); // never twice
    expect(
      (await db.client.findUniqueOrThrow({ where: { id: referrer.id } })).creditBalanceCents,
    ).toBe(2500);
    expect(
      await db.notification.count({
        where: { event: "referral.rewarded", clientId: { in: [referrer.id, friend.id] } },
      }),
    ).toBeGreaterThanOrEqual(2);
  });

  it("flags a same-address or same-card referral instead of paying", async () => {
    stripeState.on = true;
    try {
      const referrer = await makeClient({ line1: `7 ${tag} Crescent`, stripe: `cus_a_${tag}` });
      await db.client.update({
        where: { id: referrer.id },
        data: { referralCode: `S-${tag}`.toUpperCase() },
      });
      const friend = await makeClient({
        line1: `Unit 2, 7 ${tag} Crescent`,
        stripe: `cus_b_${tag}`,
      });
      stripeState.cards = { [`cus_a_${tag}`]: ["fp_same"], [`cus_b_${tag}`]: ["fp_same"] };
      const refId = await db.$transaction((tx) =>
        attachReferral(tx, {
          code: `S-${tag}`,
          refereeClientId: friend.id,
          isNewClient: true,
          email: friend.email!,
        }),
      );
      const job = await completedJob(friend);
      await payFor(job.id);
      const ref = await db.referral.findUniqueOrThrow({ where: { id: refId! } });
      expect(ref.status).toBe("FLAGGED");
      expect(ref.fraudFlags.sort()).toEqual(["same_address", "same_card"]);
      expect(
        (await db.client.findUniqueOrThrow({ where: { id: referrer.id } })).creditBalanceCents,
      ).toBe(0);
    } finally {
      stripeState.on = false;
    }
  });
});

describe("campaigns", () => {
  it("excludes an unsubscribed client, before and during a send", async () => {
    const keep = await makeClient({ consent: true });
    const gone = await makeClient({ consent: true });
    const late = await makeClient({ consent: true });
    const never = await makeClient(); // never consented
    for (const c of [keep, gone, late, never]) await payFor((await completedJob(c, 120)).id); // one-time, not seen in 90 days

    const u = await unsubscribe(unsubscribeToken(gone.contacts[0]!.id), { source: "test" });
    expect(u).toMatchObject({ ok: true, already: false });
    expect(
      (await db.contact.findUniqueOrThrow({ where: { id: gone.contacts[0]!.id } })).marketingEmail,
    ).toBe(false);

    const rules = { tags: [tag], oneTimeOnly: true, notSeenDays: 90 };
    const c = await db.campaign.create({
      data: {
        name: `Win back ${tag}`,
        subject: "Hi {{contact.firstName}}",
        body: "Come back, {{contact.firstName}}!",
        rules,
        createdById: office.id,
      },
    });
    campaignIds.push(c.id);

    vi.stubEnv("NOTIFY_DELIVERY", "queue"); // snapshot recipients first, deliver below
    const r = await launchCampaign(office, c.id);
    vi.unstubAllEnvs();
    expect(r).toMatchObject({ ok: true, status: "SENDING", count: 2 });
    const emails = (await db.campaignRecipient.findMany({ where: { campaignId: c.id } }))
      .map((x) => x.email)
      .sort();
    expect(emails).toEqual([keep.email, late.email].sort());

    // Unsubscribes after the snapshot but before delivery: skipped at send time.
    await unsubscribe(unsubscribeToken(late.contacts[0]!.id));
    await deliverCampaign(c.id);
    const done = await db.campaign.findUniqueOrThrow({
      where: { id: c.id },
      include: { recipients: true },
    });
    expect(done.status).toBe("SENT");
    expect(done.recipients.find((x) => x.email === keep.email)?.status).toBe("SENT");
    expect(done.recipients.find((x) => x.email === late.email)).toMatchObject({
      status: "SKIPPED",
      skipReason: "unsubscribed",
    });

    // Outbox files are "{timestamp}-{to}.json": read only this test's addresses.
    const files = (await readdir(OUTBOX_DIR)).filter((f) => f.endsWith(".json") && f.includes(tag));
    const mails: { to: string; subject: string; text: string; headers?: Record<string, string> }[] =
      [];
    for (const f of files) mails.push(JSON.parse(await readFile(path.join(OUTBOX_DIR, f), "utf8")));
    const sent = mails.filter((m) => m.subject === `Hi Pat${clientIds.indexOf(keep.id)}`);
    expect(sent.length).toBe(1);
    expect(sent[0]!.to).toBe(keep.email);
    expect(sent[0]!.text).toContain("/unsubscribe/");
    expect(sent[0]!.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(sent[0]!.text).toContain("Sudbury");
    const marketing = mails.filter((m) => m.subject?.startsWith("Hi Pat"));
    expect(
      marketing.some((m) => m.to === gone.email || m.to === late.email || m.to === never.email),
    ).toBe(false);
  });
});

describe("review requests", () => {
  it("emails the Google link after 5 stars at most once per 90 days", async () => {
    const c = await makeClient();
    const job = await completedJob(c);
    expect(await requestGoogleReview({ clientId: c.id, jobId: job.id, rating: 4 })).toBeNull();
    const first = await requestGoogleReview({ clientId: c.id, jobId: job.id, rating: 5 });
    expect(first).toMatch(/^https:\/\//);
    expect(await requestGoogleReview({ clientId: c.id, jobId: job.id, rating: 5 })).toBeNull();
    expect(
      await requestGoogleReview(
        { clientId: c.id, jobId: job.id, rating: 5 },
        new Date(Date.now() + 91 * 86_400_000),
      ),
    ).toMatch(/^https:\/\//);
    expect(await db.reviewRequest.count({ where: { clientId: c.id } })).toBe(2);
  });
});

describe("gift cards", () => {
  it("bought online (cardless in dev), emailed, and applied when the visit is invoiced", async () => {
    const r = await startGiftCardPurchase(
      {
        amountCents: 5000,
        purchaserName: "Sam Buyer",
        purchaserEmail: `buyer.${tag}@example.com`,
        recipientName: "Rita",
        recipientEmail: `rita.${tag}@example.com`,
        message: "Enjoy!",
      },
      { ip: `10.${Date.now() % 250}.0.1` },
    );
    expect(r).toMatchObject({ ok: true, next: "done" });
    if (!r.ok) return;
    giftIds.push(r.giftCardId);
    const card = await db.giftCard.findUniqueOrThrow({ where: { id: r.giftCardId } });
    expect(card.status).toBe("ACTIVE");
    expect(card.deliveredAt).not.toBeNull();
    expect(
      await db.notification.count({
        where: { event: "giftcard.delivered", toAddress: `rita.${tag}@example.com` },
      }),
    ).toBe(1);
    expect(await checkGiftCard(card.code.toLowerCase())).toMatchObject({
      ok: true,
      balanceCents: 5000,
    });

    const c = await makeClient();
    const job = await completedJob(c, 0, { giftCardId: card.id });
    const bill = await billJob(job.id);
    const inv = await db.invoice.findUniqueOrThrow({
      where: { id: bill.invoiceId! },
      include: { payments: true },
    });
    expect(inv.payments.find((p) => p.method === "GIFT_CARD")?.amountCents).toBe(5000);
    expect((await db.giftCard.findUniqueOrThrow({ where: { id: card.id } })).status).toBe(
      "REDEEMED",
    );
    await db.notification.deleteMany({
      where: { toAddress: { in: [`rita.${tag}@example.com`, `buyer.${tag}@example.com`] } },
    });
  });
});
