import { describe, expect, it } from "vitest";

import {
  boolArg,
  enumArg,
  instantArg,
  intArg,
  providerIdArg,
  textArg,
  uuidArg,
  uuidList,
  ymdArg,
} from "@/lib/validation/args";

import { buildCsp, makeNonce, NONCE_PATHS, staticSecurityHeaders } from "./headers";

describe("CSP", () => {
  it("nonce policy has no inline scripts and uses strict-dynamic", () => {
    const csp = buildCsp("nonce", { nonce: "abc123", dev: false });
    const script = csp.split("; ").find((d) => d.startsWith("script-src"))!;
    expect(script).toBe("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(csp).not.toContain("unsafe-eval");
  });
  it("static policy allows only named script hosts; dev adds eval + websockets", () => {
    const csp = buildCsp("static", { dev: true });
    expect(csp).toMatch(/script-src 'self' 'unsafe-inline' https:\/\/maps\.googleapis\.com/);
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain("ws:");
    expect(csp).not.toContain("upgrade-insecure-requests");
    expect(buildCsp("api")).toBe("default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  });
  it("nonce areas are the signed-in and auth pages, not the marketing site", () => {
    for (const p of [
      "/admin",
      "/admin/clients",
      "/account/invoices",
      "/staff",
      "/login",
      "/login/2fa",
      "/reset-password",
      "/pay/x.y",
    ])
      expect(NONCE_PATHS.test(p)).toBe(true);
    for (const p of [
      "/",
      "/book",
      "/cleaning-services/deep-cleaning",
      "/service-areas/sudbury",
      "/administrator",
      "/staffing",
    ])
      expect(NONCE_PATHS.test(p)).toBe(false);
  });
  it("nonces are unique 128-bit values; HSTS only in production", () => {
    const a = makeNonce();
    expect(atob(a)).toHaveLength(16);
    expect(makeNonce()).not.toBe(a);
    expect(staticSecurityHeaders(true).map((h) => h.key)).toContain("Strict-Transport-Security");
    expect(staticSecurityHeaders(false).map((h) => h.key)).not.toContain(
      "Strict-Transport-Security",
    );
    expect(staticSecurityHeaders(true).find((h) => h.key === "X-Frame-Options")?.value).toBe(
      "DENY",
    );
  });
});

describe("action argument parsing (zod)", () => {
  it("accepts only well-formed values", () => {
    expect(uuidArg("4f0e5f3c-1b2a-4c3d-8e9f-0a1b2c3d4e5f")).toBe(
      "4f0e5f3c-1b2a-4c3d-8e9f-0a1b2c3d4e5f",
    );
    expect(uuidArg("'; drop table")).toBe("");
    expect(uuidArg({ id: 1 })).toBe("");
    expect(uuidList(["4f0e5f3c-1b2a-4c3d-8e9f-0a1b2c3d4e5f", "x", 3])).toHaveLength(1);
    expect(uuidList("nope")).toEqual([]);
    expect(enumArg("skip", ["cancel", "skip"])).toBe("skip");
    expect(enumArg("rm -rf", ["cancel", "skip"])).toBeNull();
    expect(textArg("  hi  ", 10)).toBe("hi");
    expect(textArg({ toString: () => "x" }, 10)).toBe("");
    expect(textArg("abcdef", 3)).toBe("abc");
    expect(intArg("12", 0, 100)).toBe(12);
    expect(intArg("1e9", 0, 100)).toBeNull();
    expect(intArg(1.5)).toBeNull();
    expect(boolArg("true")).toBe(false);
    expect(boolArg(true)).toBe(true);
    expect(ymdArg("2026-11-18")).toBe("2026-11-18");
    expect(ymdArg("18/11/2026")).toBeNull();
    expect(instantArg("2026-11-18T15:00:00.000Z")?.toISOString()).toBe("2026-11-18T15:00:00.000Z");
    expect(instantArg("tomorrow")).toBeNull();
    expect(providerIdArg("pm_1AbCdEfGh", "pm")).toBe("pm_1AbCdEfGh");
    expect(providerIdArg("pi_1AbCdEfGh", "pm")).toBe("");
  });
});

describe("Canadian data residency", () => {
  it("only production deployments are checked; every store must be Canadian", async () => {
    const { residencyProblems } = await import("./residency");
    expect(residencyProblems({ DEPLOY_ENV: "local" })).toEqual([]);
    expect(
      residencyProblems({
        DEPLOY_ENV: "production",
        DATABASE_REGION: "ca-central-1",
        REDIS_REGION: "northamerica-northeast2",
        AWS_REGION: "ca-central-1",
        S3_BUCKET: "b",
      }),
    ).toEqual([]);
    const bad = residencyProblems({
      DEPLOY_ENV: "production",
      DATABASE_REGION: "us-east-1",
      AWS_REGION: "eu-west-1",
    });
    expect(bad).toEqual([
      'DATABASE_REGION="us-east-1" is not a Canadian region (PostgreSQL)',
      "REDIS_REGION is required in production (Redis region)",
      "S3_BUCKET is required in production (file storage)",
      'AWS_REGION="eu-west-1" is not a Canadian region (S3 file storage)',
    ]);
  });
});
