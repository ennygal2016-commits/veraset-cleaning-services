import { describe, expect, it } from "vitest";

import { areaFor, can, canAll, canAny, homeFor, safeCallbackUrl } from "./can";
import { ROLE_PERMISSIONS, type Permission, type RoleKey } from "./permissions";

const as = (...roles: RoleKey[]) => ({
  permissions: new Set<Permission>(roles.flatMap((r) => ROLE_PERMISSIONS[r])),
});

describe("can()", () => {
  it("is false for anonymous users", () => {
    expect(can(null, "clients.view")).toBe(false);
    expect(can(undefined, "portal.access")).toBe(false);
  });

  it.each<[RoleKey, Permission, boolean]>([
    ["OWNER", "settings.manage", true],
    ["OWNER", "staff.sensitive.reveal", true],
    ["OFFICE_MANAGER", "clients.edit", true],
    ["OFFICE_MANAGER", "property.access.reveal", true],
    ["OFFICE_MANAGER", "settings.manage", false],
    ["OFFICE_MANAGER", "invoices.refund", false],
    ["FINANCE", "invoices.refund", true],
    ["FINANCE", "clients.edit", false],
    ["TEAM_LEAD", "quality.edit", true],
    ["TEAM_LEAD", "admin.access", false],
    ["CLEANER", "staffapp.access", true],
    ["CLEANER", "clients.view", false],
    ["CLEANER", "admin.access", false],
    ["CLIENT", "portal.access", true],
    ["CLIENT", "jobs.view", false],
  ])("%s → %s = %s", (role, permission, expected) => {
    expect(can(as(role), permission)).toBe(expected);
  });

  it("unions permissions across multiple roles", () => {
    const user = as("OFFICE_MANAGER", "FINANCE");
    expect(can(user, "cms.edit")).toBe(true);
    expect(can(user, "invoices.refund")).toBe(true);
  });

  it("canAny / canAll", () => {
    expect(canAny(as("FINANCE"), ["cms.edit", "invoices.view"])).toBe(true);
    expect(canAll(as("FINANCE"), ["cms.edit", "invoices.view"])).toBe(false);
  });
});

describe("homeFor()", () => {
  it.each<[RoleKey, string]>([
    ["OWNER", "/admin"],
    ["OFFICE_MANAGER", "/admin"],
    ["FINANCE", "/admin"],
    ["TEAM_LEAD", "/staff"],
    ["CLEANER", "/staff"],
    ["CLIENT", "/account"],
    ["CLIENT_CONTACT", "/account"],
  ])("%s → %s", (role, path) => {
    expect(homeFor(as(role))).toBe(path);
  });

  it("sends users with no area to /access-denied", () => {
    expect(homeFor({ permissions: new Set() })).toBe("/access-denied");
  });
});

describe("areaFor()", () => {
  it("matches prefixes on segment boundaries", () => {
    expect(areaFor("/admin")?.permission).toBe("admin.access");
    expect(areaFor("/admin/clients/1")?.permission).toBe("admin.access");
    expect(areaFor("/administrator")).toBeNull();
    expect(areaFor("/staff/today")?.permission).toBe("staffapp.access");
    expect(areaFor("/")).toBeNull();
  });
});

describe("safeCallbackUrl()", () => {
  const owner = as("OWNER");
  const cleaner = as("CLEANER");
  it("keeps same-origin paths the user may enter", () => {
    expect(safeCallbackUrl("/admin/clients?page=2", owner)).toBe("/admin/clients?page=2");
    expect(safeCallbackUrl("/staff", cleaner)).toBe("/staff");
  });
  it.each([
    "https://evil.example",
    "//evil.example/admin",
    "/\\evil.example",
    "javascript:alert(1)",
    "admin",
  ])("rejects open redirect %s", (raw) => expect(safeCallbackUrl(raw, owner)).toBeNull());
  it("rejects areas the user cannot enter and auth pages", () => {
    expect(safeCallbackUrl("/admin", cleaner)).toBeNull();
    expect(safeCallbackUrl("/login/2fa", owner)).toBeNull();
    expect(safeCallbackUrl("/api/auth/signout", owner)).toBeNull();
  });
});
