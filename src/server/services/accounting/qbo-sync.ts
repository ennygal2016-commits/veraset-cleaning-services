/**
 * Pushes records to QuickBooks Online and tracks each one in SyncRecord (status, remote id, error,
 * retry schedule). Customers → Customer, invoices → Invoice (lines → mapped items, HST → mapped tax
 * code, discount line), payments → Payment linked to the invoice, refunds → RefundReceipt, stand-alone
 * credit notes → CreditMemo. Dependencies are pushed first (customer before invoice before payment).
 * Failures back off 1 min → 5 min → 30 min → 2 h → 12 h, then wait for a manual retry.
 */
import "server-only";

import type { SyncRecord } from "@prisma/client";

import { splitInclusive, ymdOf } from "@/lib/billing/invoice-math";
import { db } from "@/server/db";
import { qboQuote } from "@/server/integrations/quickbooks";

import { getConnection, parseMapping, qbo, type QboMapping } from "./qbo-connection";
import type { SyncEntity } from "./sync-queue";

const BACKOFF_MIN = [1, 5, 30, 120, 720];
export const MAX_ATTEMPTS = 8;
const dollars = (cents: number) => Math.round(cents) / 100;
type Pushed = { externalId: string; syncToken?: string } | { skipped: string };
type QboEntity = { Id: string; SyncToken: string };

async function record(entity: SyncEntity, entityId: string) {
  return db.syncRecord.upsert({
    where: { provider_entity_entityId: { provider: "QUICKBOOKS", entity, entityId } },
    create: { provider: "QUICKBOOKS", entity, entityId, status: "PENDING" },
    update: {},
  });
}

/** Push (or re-push) one record now and store the outcome. */
export async function syncOne(
  entity: SyncEntity,
  entityId: string,
  now = new Date(),
): Promise<SyncRecord> {
  const rec = await record(entity, entityId);
  try {
    const conn = await getConnection();
    if (!conn || conn.status !== "CONNECTED") throw new Error("QuickBooks isn't connected.");
    const mapping = parseMapping(conn.mapping);
    const out = await PUSH[entity](entityId, rec, mapping);
    if ("skipped" in out)
      return db.syncRecord.update({
        where: { id: rec.id },
        data: { status: "SKIPPED", lastError: out.skipped, nextAttemptAt: null, syncedAt: now },
      });
    return db.syncRecord.update({
      where: { id: rec.id },
      data: {
        status: "SYNCED",
        externalId: out.externalId,
        syncToken: out.syncToken ?? null,
        lastError: null,
        nextAttemptAt: null,
        syncedAt: now,
        attempts: { increment: 1 },
      },
    });
  } catch (err) {
    const attempts = rec.attempts + 1;
    const wait =
      attempts < MAX_ATTEMPTS ? BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)]! : null;
    return db.syncRecord.update({
      where: { id: rec.id },
      data: {
        status: "FAILED",
        attempts,
        lastError: (err as Error).message.slice(0, 1000),
        nextAttemptAt: wait ? new Date(now.getTime() + wait * 60_000) : null,
      },
    });
  }
}

/** Ensures a dependency exists remotely; returns its QuickBooks id. */
async function ensure(entity: SyncEntity, entityId: string) {
  const rec = await db.syncRecord.findUnique({
    where: { provider_entity_entityId: { provider: "QUICKBOOKS", entity, entityId } },
  });
  if (rec?.status === "SYNCED" && rec.externalId) return rec.externalId;
  const r = await syncOne(entity, entityId);
  if (r.status !== "SYNCED" || !r.externalId)
    throw new Error(`${entity} must sync first: ${r.lastError ?? "not synced"}`);
  return r.externalId;
}

async function current(kind: string, id: string) {
  const r = await qbo<Record<string, QboEntity>>("GET", `${kind.toLowerCase()}/${id}`);
  return r[kind]!;
}

async function upsertRemote(
  kind: string,
  rec: SyncRecord,
  body: Record<string, unknown>,
): Promise<Pushed> {
  if (rec.externalId) {
    const cur = await current(kind, rec.externalId);
    const r = await qbo<Record<string, QboEntity>>("POST", kind.toLowerCase(), {
      ...body,
      Id: cur.Id,
      SyncToken: cur.SyncToken,
      sparse: true,
    });
    return { externalId: r[kind]!.Id, syncToken: r[kind]!.SyncToken };
  }
  const r = await qbo<Record<string, QboEntity>>("POST", kind.toLowerCase(), body);
  return { externalId: r[kind]!.Id, syncToken: r[kind]!.SyncToken };
}

const item = (m: QboMapping, key: string | null | undefined, fallback: string) =>
  (key && m.items[key]) || m.items[fallback] || m.items.default;

async function pushClient(id: string, rec: SyncRecord): Promise<Pushed> {
  const c = await db.client.findUniqueOrThrow({
    where: { id },
    select: {
      number: true,
      displayName: true,
      companyName: true,
      email: true,
      phone: true,
      billingLine1: true,
      billingLine2: true,
      billingCity: true,
      billingProvince: true,
      billingPostalCode: true,
    },
  });
  // DisplayName must be unique in QuickBooks; the client number keeps it so. Re-link by name after a lost response.
  const displayName = `${c.companyName ?? c.displayName} (#${c.number})`.slice(0, 100);
  if (!rec.externalId) {
    const found = await qbo<{ QueryResponse: { Customer?: QboEntity[] } }>(
      "GET",
      `query?query=${encodeURIComponent(`select Id, SyncToken from Customer where DisplayName = ${qboQuote(displayName)}`)}`,
    );
    if (found.QueryResponse.Customer?.[0])
      rec = { ...rec, externalId: found.QueryResponse.Customer[0].Id };
  }
  return upsertRemote("Customer", rec, {
    DisplayName: displayName,
    CompanyName: c.companyName ?? undefined,
    GivenName: c.companyName ? undefined : c.displayName.split(" ")[0],
    FamilyName: c.companyName
      ? undefined
      : c.displayName.split(" ").slice(1).join(" ") || undefined,
    PrimaryEmailAddr: c.email ? { Address: c.email } : undefined,
    PrimaryPhone: c.phone ? { FreeFormNumber: c.phone } : undefined,
    BillAddr: c.billingLine1
      ? {
          Line1: c.billingLine1,
          Line2: c.billingLine2 ?? undefined,
          City: c.billingCity ?? undefined,
          CountrySubDivisionCode: c.billingProvince,
          PostalCode: c.billingPostalCode ?? undefined,
          Country: "CA",
        }
      : undefined,
  });
}

async function pushInvoice(id: string, rec: SyncRecord, m: QboMapping): Promise<Pushed> {
  const inv = await db.invoice.findUniqueOrThrow({
    where: { id },
    include: { lines: { orderBy: { sortOrder: "asc" } } },
  });
  if (inv.status === "DRAFT") return { skipped: "Drafts are pushed when finalised." };
  if (inv.status === "VOID") {
    if (!rec.externalId) return { skipped: "Voided before it was synced." };
    const cur = await current("Invoice", rec.externalId);
    const r = await qbo<{ Invoice: QboEntity }>("POST", "invoice?operation=void", {
      Id: cur.Id,
      SyncToken: cur.SyncToken,
    });
    return { externalId: r.Invoice.Id, syncToken: r.Invoice.SyncToken };
  }
  if (!m.taxCodeId) throw new Error("Map HST to a QuickBooks tax code in Settings → Accounting.");
  const customer = await ensure("Client", inv.clientId);
  const Line: Record<string, unknown>[] = inv.lines.map((l) => {
    const ref = item(
      m,
      l.serviceId,
      l.kind === "LATE_FEE" ? "late_fee" : l.kind === "FEE" ? "fee" : "default",
    );
    if (!ref)
      throw new Error(`Map "${l.description}" to a QuickBooks item (or set a default item).`);
    const taxCode = l.taxable ? m.taxCodeId : (m.exemptTaxCodeId ?? m.taxCodeId);
    return {
      DetailType: "SalesItemLineDetail",
      Amount: dollars(l.totalCents),
      Description: l.description.slice(0, 4000),
      SalesItemLineDetail: {
        ItemRef: { value: ref },
        Qty: l.quantity,
        UnitPrice: dollars(l.unitPriceCents),
        TaxCodeRef: { value: taxCode },
      },
    };
  });
  if (inv.discountCents > 0)
    Line.push({
      DetailType: "DiscountLineDetail",
      Amount: dollars(inv.discountCents),
      DiscountLineDetail: { PercentBased: false },
    });
  return upsertRemote("Invoice", rec, {
    DocNumber: inv.number.slice(0, 21),
    TxnDate: ymdOf(inv.issueDate),
    DueDate: ymdOf(inv.dueDate),
    CustomerRef: { value: customer },
    GlobalTaxCalculation: "TaxExcluded",
    Line,
    PrivateNote: `Brightnest ${inv.number}`,
  });
}

async function pushPayment(id: string, rec: SyncRecord, m: QboMapping): Promise<Pushed> {
  const p = await db.payment.findUniqueOrThrow({ where: { id } });
  if (!p.invoiceId) return { skipped: "Deposit not yet applied to an invoice." };
  if (!["SUCCEEDED", "PARTIALLY_REFUNDED", "REFUNDED"].includes(p.status))
    return { skipped: `Payment is ${p.status.toLowerCase()}.` };
  if (rec.externalId) return { externalId: rec.externalId, syncToken: rec.syncToken ?? undefined }; // payments are immutable here; refunds are separate
  const [customer, invoice] = [
    await ensure("Client", p.clientId),
    await ensure("Invoice", p.invoiceId),
  ];
  const r = await qbo<{ Payment: QboEntity }>("POST", "payment", {
    CustomerRef: { value: customer },
    TotalAmt: dollars(p.amountCents),
    TxnDate: ymdOf(p.receivedAt ?? p.createdAt),
    PaymentRefNum: (p.reference ?? p.processorId ?? p.method).slice(0, 21),
    DepositToAccountRef: m.depositAccountId ? { value: m.depositAccountId } : undefined,
    PrivateNote: `Brightnest ${p.method}${p.processorId ? ` ${p.processorId}` : ""}`,
    Line: [{ Amount: dollars(p.amountCents), LinkedTxn: [{ TxnId: invoice, TxnType: "Invoice" }] }],
  });
  return { externalId: r.Payment.Id, syncToken: r.Payment.SyncToken };
}

async function pushRefund(id: string, rec: SyncRecord, m: QboMapping): Promise<Pushed> {
  const r = await db.refund.findUniqueOrThrow({
    where: { id },
    include: { payment: { include: { invoice: { select: { taxRateBps: true } } } } },
  });
  if (r.status !== "SUCCEEDED") return { skipped: `Refund is ${r.status.toLowerCase()}.` };
  if (rec.externalId) return { externalId: rec.externalId, syncToken: rec.syncToken ?? undefined };
  if (!m.depositAccountId || !m.taxCodeId)
    throw new Error("Map the deposit account and HST tax code in Settings → Accounting.");
  const ref = item(m, null, "default");
  if (!ref) throw new Error("Set a default QuickBooks item for refunds and credits.");
  const customer = await ensure("Client", r.payment.clientId);
  const split = splitInclusive(r.amountCents, r.payment.invoice?.taxRateBps ?? 1300);
  const out = await qbo<{ RefundReceipt: QboEntity }>("POST", "refundreceipt", {
    CustomerRef: { value: customer },
    TxnDate: ymdOf(r.refundedAt ?? r.createdAt),
    DepositToAccountRef: { value: m.depositAccountId },
    GlobalTaxCalculation: "TaxExcluded",
    PaymentRefNum: (r.processorId ?? "refund").slice(0, 21),
    PrivateNote: r.reason?.slice(0, 4000),
    Line: [
      {
        DetailType: "SalesItemLineDetail",
        Amount: dollars(split.amountCents),
        Description: `Refund: ${r.reason ?? ""}`.slice(0, 4000),
        SalesItemLineDetail: {
          ItemRef: { value: ref },
          Qty: 1,
          UnitPrice: dollars(split.amountCents),
          TaxCodeRef: { value: m.taxCodeId },
        },
      },
    ],
  });
  return { externalId: out.RefundReceipt.Id, syncToken: out.RefundReceipt.SyncToken };
}

async function pushCreditNote(id: string, rec: SyncRecord, m: QboMapping): Promise<Pushed> {
  const cn = await db.creditNote.findUniqueOrThrow({ where: { id } });
  if (rec.externalId) return { externalId: rec.externalId, syncToken: rec.syncToken ?? undefined };
  if (!m.taxCodeId) throw new Error("Map HST to a QuickBooks tax code in Settings → Accounting.");
  const ref = item(m, null, "default");
  if (!ref) throw new Error("Set a default QuickBooks item for refunds and credits.");
  const customer = await ensure("Client", cn.clientId);
  const out = await qbo<{ CreditMemo: QboEntity }>("POST", "creditmemo", {
    DocNumber: cn.number.slice(0, 21),
    CustomerRef: { value: customer },
    TxnDate: ymdOf(cn.createdAt),
    GlobalTaxCalculation: "TaxExcluded",
    PrivateNote: cn.reason.slice(0, 4000),
    Line: [
      {
        DetailType: "SalesItemLineDetail",
        Amount: dollars(cn.amountCents),
        Description: cn.reason.slice(0, 4000),
        SalesItemLineDetail: {
          ItemRef: { value: ref },
          Qty: 1,
          UnitPrice: dollars(cn.amountCents),
          TaxCodeRef: { value: cn.taxCents > 0 ? m.taxCodeId : (m.exemptTaxCodeId ?? m.taxCodeId) },
        },
      },
    ],
  });
  return { externalId: out.CreditMemo.Id, syncToken: out.CreditMemo.SyncToken };
}

const PUSH: Record<SyncEntity, (id: string, rec: SyncRecord, m: QboMapping) => Promise<Pushed>> = {
  Client: pushClient,
  Invoice: pushInvoice,
  Payment: pushPayment,
  Refund: pushRefund,
  CreditNote: pushCreditNote,
};

/** Worker sweep: due PENDING/FAILED records, oldest first. */
export async function retryDue(now = new Date(), limit = 50) {
  const conn = await getConnection();
  if (!conn || conn.status !== "CONNECTED") return { tried: 0, synced: 0 };
  const due = await db.syncRecord.findMany({
    where: {
      provider: "QUICKBOOKS",
      status: { in: ["PENDING", "FAILED"] },
      nextAttemptAt: { lte: now },
    },
    orderBy: { nextAttemptAt: "asc" },
    take: limit,
  });
  let synced = 0;
  for (const r of due)
    if ((await syncOne(r.entity as SyncEntity, r.entityId, now)).status === "SYNCED") synced++;
  return { tried: due.length, synced };
}
