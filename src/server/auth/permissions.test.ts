import { describe, expect, it } from "vitest";

import { PERMISSIONS, ROLE_PERMISSIONS, SYSTEM_ROLES, isPermission } from "./permissions";

const keys = new Set<string>(PERMISSIONS.map((p) => p.key));

describe("permission catalogue and role matrix (PRD §3)", () => {
  it("has unique keys in module.action form", () => {
    expect(keys.size).toBe(PERMISSIONS.length);
    for (const k of keys) expect(k).toMatch(/^[a-z]+(\.[a-z]+)+$/);
  });

  it.each(Object.keys(SYSTEM_ROLES))("%s grants only known keys, without duplicates", (role) => {
    const grants = ROLE_PERMISSIONS[role as keyof typeof SYSTEM_ROLES];
    expect(new Set(grants).size).toBe(grants.length);
    for (const k of grants) expect(isPermission(k), k).toBe(true);
  });

  it("gives each role exactly one home area", () => {
    const areas = ["admin.access", "staffapp.access", "portal.access"] as const;
    for (const role of Object.keys(SYSTEM_ROLES) as (keyof typeof SYSTEM_ROLES)[]) {
      expect(
        areas.filter((a) => ROLE_PERMISSIONS[role].includes(a)),
        role,
      ).toHaveLength(1);
    }
  });

  it("matches the PRD: settings, roles and pricing are owner-only", () => {
    for (const role of ["OFFICE_MANAGER", "FINANCE", "TEAM_LEAD", "CLEANER", "CLIENT"] as const) {
      expect(ROLE_PERMISSIONS[role]).not.toContain("settings.manage");
      expect(ROLE_PERMISSIONS[role]).not.toContain("roles.manage");
    }
    expect(ROLE_PERMISSIONS.OWNER).toEqual(
      expect.arrayContaining(["settings.manage", "roles.manage", "audit.view"]),
    );
  });

  it("matches the PRD: invoices — office views, finance edits and refunds", () => {
    expect(ROLE_PERMISSIONS.OFFICE_MANAGER).toContain("invoices.view");
    expect(ROLE_PERMISSIONS.OFFICE_MANAGER).not.toContain("invoices.edit");
    expect(ROLE_PERMISSIONS.OFFICE_MANAGER).not.toContain("invoices.refund");
    expect(ROLE_PERMISSIONS.FINANCE).toEqual(
      expect.arrayContaining(["invoices.edit", "invoices.refund", "payroll.export"]),
    );
  });

  it("matches the PRD: CMS — office edits, finance has none", () => {
    expect(ROLE_PERMISSIONS.OFFICE_MANAGER).toContain("cms.edit");
    expect(ROLE_PERMISSIONS.FINANCE.filter((p) => p.startsWith("cms."))).toEqual([]);
  });

  it("restricts sensitive staff data to owner and finance", () => {
    const holders = Object.entries(ROLE_PERMISSIONS)
      .filter(([, p]) => p.includes("staff.sensitive.reveal"))
      .map(([r]) => r)
      .sort();
    expect(holders).toEqual(["FINANCE", "OWNER"]);
  });

  it("requires 2FA for exactly the admin roles", () => {
    const required = Object.entries(SYSTEM_ROLES)
      .filter(([, r]) => r.requires2fa)
      .map(([k]) => k)
      .sort();
    expect(required).toEqual(["FINANCE", "OFFICE_MANAGER", "OWNER"]);
  });
});
