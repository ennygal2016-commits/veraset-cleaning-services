import { describe, expect, it } from "vitest";

import {
  invoiceWhere,
  jobWhere,
  propertyWhere,
  quoteWhere,
  ticketWhere,
  visiblePropertyIds,
  type PortalScope,
} from "./scope-where";

const owner: PortalScope = {
  userId: "u1",
  clientId: "c1",
  contactId: "k1",
  clientType: "RESIDENTIAL",
  propertyIds: ["p1", "p2"],
  restricted: false,
  activePropertyId: null,
  canBilling: true,
  canQuotes: true,
};
const site: PortalScope = {
  ...owner,
  clientType: "COMMERCIAL",
  userId: "u2",
  contactId: "k2",
  propertyIds: ["p1"],
  restricted: true,
  canBilling: false,
  canQuotes: false,
};

describe("portal scope builders", () => {
  it("always pin the client id and exclude soft-deleted rows", () => {
    for (const w of [
      jobWhere(owner),
      propertyWhere(owner),
      ticketWhere(owner),
      invoiceWhere(owner),
      quoteWhere(owner),
    ]) {
      expect(JSON.stringify(w)).toContain('"clientId":"c1"');
      expect(JSON.stringify(w)).toContain('"deletedAt":null');
    }
  });
  it("caller filters are ANDed, so they can't widen the scope", () => {
    const w = jobWhere(owner, { clientId: "someone-else" } as never);
    expect(w.AND).toEqual(
      expect.arrayContaining([{ clientId: "c1", deletedAt: null }, { clientId: "someone-else" }]),
    );
  });
  it("restricted contacts only see assigned locations", () => {
    expect(jobWhere(site).AND).toContainEqual({ propertyId: { in: ["p1"] } });
    expect(propertyWhere(site).AND).toContainEqual({ id: { in: ["p1"] } });
    expect(ticketWhere(site).AND).toContainEqual({
      OR: [{ propertyId: { in: ["p1"] } }, { createdById: "u2" }],
    });
  });
  it("location switcher narrows to the active location, and can't reach a foreign one", () => {
    expect(visiblePropertyIds({ ...owner, activePropertyId: "p2" })).toEqual(["p2"]);
    expect(visiblePropertyIds({ ...site, activePropertyId: "p2" })).toEqual(["p1"]);
    expect(jobWhere({ ...owner, activePropertyId: "p2" }).AND).toContainEqual({
      propertyId: { in: ["p2"] },
    });
    expect(jobWhere(owner).AND).toContainEqual({});
  });
  it("billing and quotes match nothing without those permissions", () => {
    expect(invoiceWhere(site)).toEqual({ id: { in: [] } });
    expect(quoteWhere(site)).toEqual({ id: { in: [] } });
  });
  it("draft invoices and quotes are never shown", () => {
    expect(JSON.stringify(invoiceWhere(owner))).toContain('"status":{"not":"DRAFT"}');
    expect(JSON.stringify(quoteWhere(owner))).not.toContain("DRAFT");
  });
});
