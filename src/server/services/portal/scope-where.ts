/**
 * Row-level access for the client portal. Every portal query is built from a PortalScope through
 * these helpers, so a client can only ever match their own rows (and a restricted site contact
 * only rows for their assigned locations). Pure: unit-tested in scope-where.test.ts.
 */
import type { ClientType, Prisma } from "@prisma/client";

export type PortalScope = {
  userId: string;
  clientId: string;
  contactId: string;
  clientType: ClientType;
  /** Locations this person may see. For full-access contacts: every active property of the client. */
  propertyIds: string[];
  /** True for CLIENT_CONTACT users limited to assigned locations. */
  restricted: boolean;
  /** Location switcher choice (commercial). null = all allowed locations. */
  activePropertyId: string | null;
  canBilling: boolean;
  canQuotes: boolean;
};

/** Properties in view: the active one, or all allowed (restricted contacts never see others). */
export function visiblePropertyIds(s: PortalScope): string[] {
  if (s.activePropertyId && s.propertyIds.includes(s.activePropertyId)) return [s.activePropertyId];
  return s.propertyIds;
}

const narrowsProperties = (s: PortalScope) => s.restricted || Boolean(s.activePropertyId);

export function jobWhere(s: PortalScope, extra: Prisma.JobWhereInput = {}): Prisma.JobWhereInput {
  return {
    AND: [
      { clientId: s.clientId, deletedAt: null },
      narrowsProperties(s) ? { propertyId: { in: visiblePropertyIds(s) } } : {},
      extra,
    ],
  };
}

export function planWhere(
  s: PortalScope,
  extra: Prisma.RecurringPlanWhereInput = {},
): Prisma.RecurringPlanWhereInput {
  return {
    AND: [
      { clientId: s.clientId, deletedAt: null },
      narrowsProperties(s) ? { propertyId: { in: visiblePropertyIds(s) } } : {},
      extra,
    ],
  };
}

export function propertyWhere(
  s: PortalScope,
  extra: Prisma.PropertyWhereInput = {},
): Prisma.PropertyWhereInput {
  return {
    AND: [
      { clientId: s.clientId, deletedAt: null },
      s.restricted ? { id: { in: s.propertyIds } } : {},
      extra,
    ],
  };
}

/** Invoices are account-level: only people with billing access see them. */
export function invoiceWhere(
  s: PortalScope,
  extra: Prisma.InvoiceWhereInput = {},
): Prisma.InvoiceWhereInput {
  if (!s.canBilling) return { id: { in: [] } };
  return { AND: [{ clientId: s.clientId, deletedAt: null, status: { not: "DRAFT" } }, extra] };
}

export function quoteWhere(
  s: PortalScope,
  extra: Prisma.QuoteWhereInput = {},
): Prisma.QuoteWhereInput {
  if (!s.canQuotes) return { id: { in: [] } };
  return {
    AND: [
      {
        clientId: s.clientId,
        deletedAt: null,
        status: { in: ["SENT", "VIEWED", "ACCEPTED", "DECLINED", "EXPIRED"] },
      },
      extra,
    ],
  };
}

/** Restricted contacts see tickets for their locations or ones they opened themselves. */
export function ticketWhere(
  s: PortalScope,
  extra: Prisma.TicketWhereInput = {},
): Prisma.TicketWhereInput {
  return {
    AND: [
      { clientId: s.clientId, deletedAt: null },
      s.restricted
        ? { OR: [{ propertyId: { in: s.propertyIds } }, { createdById: s.userId }] }
        : {},
      extra,
    ],
  };
}
