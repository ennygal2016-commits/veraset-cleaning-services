import { describe, expect, it } from "vitest";

import { blockSchema } from "@/lib/content/blocks";
import { blocksToDoc, docToBlocks, type PMDoc } from "@/lib/content/tiptap";
import { imageSize } from "@/lib/image-size";
import { rejectPromo, type PromoContext } from "@/server/services/pricing-promo";

import { isLive, publishState, slugify } from "./publishing";
import { checkRedirect, matchRedirect, normalizePath } from "./redirects";
import {
  addressKey,
  formatGiftCode,
  referralFraudFlags,
  reviewRequestAllowed,
  snippetPreview,
  type ReferralParty,
} from "./rules";
import { checkRules, describeRules, parseRules } from "./segments";

const now = new Date("2026-11-17T15:00:00Z");

describe("publishing", () => {
  it("publish keeps the first publish date; schedule needs a future time", () => {
    const first = new Date("2026-01-01T00:00:00Z");
    expect(publishState("publish", { current: first, now })).toEqual({
      ok: true,
      status: "PUBLISHED",
      publishedAt: first,
    });
    expect(publishState("publish", { current: null, now })).toMatchObject({
      status: "PUBLISHED",
      publishedAt: now,
    });
    expect(publishState("schedule", { at: new Date(now.getTime() + 30_000), now }).ok).toBe(false);
    expect(publishState("schedule", { at: null, now }).ok).toBe(false);
    expect(publishState("schedule", { at: new Date("2026-12-01T14:00:00Z"), now })).toMatchObject({
      status: "SCHEDULED",
    });
    expect(publishState("draft", { current: first, now })).toMatchObject({
      status: "DRAFT",
      publishedAt: first,
    });
  });
  it("scheduled content is live once its time passes", () => {
    expect(isLive("SCHEDULED", new Date("2026-11-17T14:59:00Z"), now)).toBe(true);
    expect(isLive("SCHEDULED", new Date("2026-11-17T15:01:00Z"), now)).toBe(false);
    expect(isLive("DRAFT", null, now)).toBe(false);
    expect(isLive("PUBLISHED", null, now)).toBe(true);
  });
  it("slugify", () => {
    expect(slugify("Deep cleaning in Ajax!")).toBe("deep-cleaning-in-ajax");
    expect(slugify("Côte-Saint-Luc")).toBe("cote-saint-luc");
    expect(slugify("About / Our story", { allowSlash: true })).toBe("about/our-story");
  });
});

describe("redirects", () => {
  const existing = [{ id: "1", fromPath: "/old", toPath: "/new" }];
  it("normalises paths", () => {
    expect(normalizePath("/Old-Page/?utm=x")).toBe("/old-page");
    expect(normalizePath("https://example.com/a/b/")).toBe("/a/b");
    expect(normalizePath("/../etc")).toBeNull();
  });
  it("refuses app paths, self-redirects, duplicates and chains", () => {
    expect(checkRedirect({ from: "/admin/x", to: "/" }, existing).ok).toBe(false);
    expect(checkRedirect({ from: "/a", to: "/A/" }, existing).ok).toBe(false);
    expect(checkRedirect({ from: "/old/", to: "/x" }, existing)).toMatchObject({
      ok: false,
      error: expect.stringContaining("already"),
    });
    expect(checkRedirect({ from: "/older", to: "/old" }, existing)).toMatchObject({
      ok: false,
      error: expect.stringContaining("itself redirected"),
    });
    expect(checkRedirect({ from: "/new", to: "/newest" }, existing)).toMatchObject({
      ok: false,
      error: expect.stringContaining("chain"),
    });
    expect(checkRedirect({ from: "/x", to: "javascript:alert(1)" }, existing).ok).toBe(false);
    expect(
      checkRedirect({ from: "/blog-old", to: "https://partner.example/page" }, existing),
    ).toMatchObject({ ok: true, fromPath: "/blog-old" });
    expect(checkRedirect({ id: "1", from: "/old", to: "/newer" }, existing)).toMatchObject({
      ok: true,
    }); // editing itself
  });
  it("matches case- and slash-insensitively", () => {
    const map = new Map([["/old", { toPath: "/new", permanent: true }]]);
    expect(matchRedirect("/OLD/", map)?.toPath).toBe("/new");
    expect(matchRedirect("/other", map)).toBeNull();
  });
});

describe("SEO snippet", () => {
  it("truncates like Google and flags lengths", () => {
    const s = snippetPreview({
      title: "A".repeat(70),
      description: "short",
      url: "https://brightnest.ca/service-areas/ajax",
    });
    expect(s.title.length).toBeLessThanOrEqual(60);
    expect(s.titleTooLong).toBe(true);
    expect(s.descriptionTooShort).toBe(true);
    expect(s.crumb).toBe("brightnest.ca › service-areas › ajax");
  });
});

describe("review requests", () => {
  it("5 stars only, once per 90 days", () => {
    expect(reviewRequestAllowed(4, null, now)).toBe(false);
    expect(reviewRequestAllowed(5, null, now)).toBe(true);
    expect(reviewRequestAllowed(5, new Date(now.getTime() - 89 * 86_400_000), now)).toBe(false);
    expect(reviewRequestAllowed(5, new Date(now.getTime() - 90 * 86_400_000), now)).toBe(true);
  });
});

describe("referral fraud checks", () => {
  const base = (over: Partial<ReferralParty>): ReferralParty => ({
    clientId: "a",
    addresses: [{ line1: "12 Logan Ave", postalCode: "M4M 2N1" }],
    emails: ["priya@example.com"],
    phones: ["(416) 555-0101"],
    cards: ["fp_1"],
    ...over,
  });
  it("passes a genuine friend", () => {
    expect(
      referralFraudFlags(
        base({}),
        base({
          clientId: "b",
          addresses: [{ line1: "40 Pape Ave", postalCode: "M4M 2V5" }],
          emails: ["jo@example.com"],
          phones: ["4165550199"],
          cards: ["fp_2"],
        }),
      ),
    ).toEqual([]);
  });
  it("flags same address (unit/format variations), same card, same contact, self", () => {
    expect(addressKey({ line1: "Unit 4, 12 Logan Avenue", postalCode: "m4m2n1" })).toBe(
      addressKey({ line1: "12 logan ave #4", postalCode: "M4M 2N1" }),
    );
    const friend = base({
      clientId: "b",
      addresses: [{ line1: "12 LOGAN AVE.", postalCode: "M4M2N1" }],
      emails: ["x@example.com"],
      phones: ["+1 416 555 0101"],
      cards: ["fp_1"],
    });
    expect(referralFraudFlags(base({}), friend).sort()).toEqual([
      "same_address",
      "same_card",
      "same_contact",
    ]);
    expect(referralFraudFlags(base({}), base({}))).toContain("self");
  });
});

describe("gift card codes", () => {
  it("formats 12 unambiguous characters", () => {
    const code = formatGiftCode(new Uint8Array(12).map((_, i) => i * 17));
    expect(code).toMatch(/^BN-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(code).not.toMatch(/[01IO]/);
  });
});

describe("segments", () => {
  it("parses defaults, validates combinations and describes in English", () => {
    const r = parseRules({ oneTimeOnly: true, notSeenDays: 90, clientTypes: ["RESIDENTIAL"] });
    expect(describeRules(r)).toBe(
      "One-time residential clients, not seen in 90 days · marketing consent only",
    );
    expect(checkRules(parseRules({ notSeenDays: 30, seenWithinDays: 60 }))).toMatch(/shorter/);
    expect(checkRules(parseRules({ oneTimeOnly: true, plan: "active" }))).toBeTruthy();
    expect(parseRules({ plan: "nonsense" }).plan).toBe("any"); // invalid → empty rules
  });
});

describe("promo service restriction", () => {
  const ctx = (serviceIds: string[], ctxServices?: string[]): PromoContext => ({
    code: "DEEP10",
    clientRedemptions: 0,
    isFirstClean: true,
    serviceIds: ctxServices,
    record: {
      id: "p",
      code: "DEEP10",
      type: "PERCENT",
      amount: 1000,
      active: true,
      deletedAt: null,
      startsAt: null,
      expiresAt: null,
      maxRedemptions: null,
      redemptionCount: 0,
      perClientLimit: 1,
      firstCleanOnly: false,
      minSubtotalCents: null,
      serviceIds,
    },
  });
  it("applies only to the listed services", () => {
    expect(rejectPromo(ctx(["deep"], ["regular"]), 20000, now)).toBe("service");
    expect(rejectPromo(ctx(["deep"], ["deep"]), 20000, now)).toBeNull();
    expect(rejectPromo(ctx([], ["regular"]), 20000, now)).toBeNull();
  });
});

describe("TipTap ⇄ blocks", () => {
  const blocks = [
    { type: "heading" as const, level: 2 as const, text: "Kitchen" },
    { type: "paragraph" as const, text: "Wipe **all** counters, see [pricing](/pricing)." },
    { type: "list" as const, ordered: true, items: ["Dust", "Mop"] },
    { type: "quote" as const, text: "Spotless!" },
    { type: "callout" as const, tone: "sun" as const, title: "Tip", text: "Open a window." },
    {
      type: "image" as const,
      src: "/media/11111111-2222-3333-4444-555555555555",
      alt: "Counter",
      caption: "After",
      width: 800,
      height: 600,
    },
  ];
  it("round-trips every block type", () => {
    const back = docToBlocks(blocksToDoc(blocks));
    expect(back).toEqual(blocks);
    for (const b of back) expect(blockSchema.safeParse(b).success).toBe(true);
  });
  it("drops empty paragraphs and non-library images, softens stray syntax", () => {
    const doc: PMDoc = {
      type: "doc",
      content: [
        { type: "paragraph" },
        { type: "image", attrs: { src: "https://evil.example/x.png" } },
        { type: "paragraph", content: [{ type: "text", text: "a ** b" }] },
      ],
    };
    expect(docToBlocks(doc)).toEqual([{ type: "paragraph", text: "a * b" }]);
  });
});

describe("imageSize", () => {
  it("reads PNG dimensions", () => {
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    new DataView(png.buffer).setUint32(16, 640);
    new DataView(png.buffer).setUint32(20, 480);
    expect(imageSize(png)).toEqual({ width: 640, height: 480 });
    expect(imageSize(new Uint8Array(30))).toBeNull();
  });
});
