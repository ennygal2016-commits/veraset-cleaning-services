import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { server } from "@/test/msw/server";

const ENV = { ...process.env };
afterEach(() => {
  process.env = { ...ENV };
  vi.resetModules();
});

async function load(env: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined)
      delete process.env[k]; // assigning undefined would store the string "undefined"
    else process.env[k] = v;
  }
  return import("./turnstile");
}

describe("verifyTurnstile", () => {
  it("skips verification in development when no secret is set", async () => {
    const { verifyTurnstile } = await load({
      TURNSTILE_SECRET_KEY: undefined,
      NODE_ENV: "development",
    });
    expect(await verifyTurnstile(null)).toEqual({ ok: true, skipped: true });
  });

  it("fails closed in production when no secret is set", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { verifyTurnstile } = await load({
      TURNSTILE_SECRET_KEY: undefined,
      NODE_ENV: "production",
    });
    expect((await verifyTurnstile("token")).ok).toBe(false);
    spy.mockRestore();
  });

  it("posts the token (and IP) to Cloudflare and honours the answer", async () => {
    const { verifyTurnstile, TURNSTILE_VERIFY_URL } = await load({
      TURNSTILE_SECRET_KEY: "secret",
      NODE_ENV: "production",
    });
    let body = "";
    server.use(
      http.post(TURNSTILE_VERIFY_URL, async ({ request }) => {
        body = await request.text();
        return HttpResponse.json({ success: body.includes("response=good") });
      }),
    );
    expect((await verifyTurnstile("good", "203.0.113.5")).ok).toBe(true);
    expect(body).toContain("remoteip=203.0.113.5");
    expect((await verifyTurnstile("bad")).ok).toBe(false);
  });

  it("rejects a missing token and network failures", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { verifyTurnstile, TURNSTILE_VERIFY_URL } = await load({
      TURNSTILE_SECRET_KEY: "secret",
      NODE_ENV: "production",
    });
    expect((await verifyTurnstile("")).ok).toBe(false);
    server.use(http.post(TURNSTILE_VERIFY_URL, () => HttpResponse.error()));
    expect(await verifyTurnstile("x")).toMatchObject({ ok: false, errors: ["network"] });
    spy.mockRestore();
  });
});
