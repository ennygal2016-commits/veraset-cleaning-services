import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { twilioSignature, verifyTwilioSignature } from "@/server/integrations/twilio-signature";

import {
  parseSlaPolicy,
  slaCountdown,
  slaHours,
  slaState,
  smsKeyword,
  stripQuotedReply,
  ticketNumberFromSubject,
} from "./support";

describe("SLA policy", () => {
  const p = parseSlaPolicy({
    ticketHours: { URGENT: 2, HIGH: 8, NORMAL: 24, LOW: 72 },
    typeHours: { DAMAGE: { NORMAL: 8, LOW: -1 } },
    atRiskMinutes: 60,
  });
  it("uses the type override for that priority, else the priority default", () => {
    expect(slaHours(p, "DAMAGE", "NORMAL")).toBe(8);
    expect(slaHours(p, "DAMAGE", "LOW")).toBe(72); // invalid override ignored
    expect(slaHours(p, "BILLING", "HIGH")).toBe(8);
    expect(p.atRiskMinutes).toBe(60);
  });
  it("falls back to defaults for garbage", () => {
    expect(parseSlaPolicy(null).ticketHours.NORMAL).toBe(24);
    expect(parseSlaPolicy({ ticketHours: { NORMAL: "x" } }).ticketHours.NORMAL).toBe(24);
  });
  it("states: ok → at risk → breached; met or breached once resolved", () => {
    const now = new Date("2026-11-15T12:00:00Z");
    const due = (h: number) => new Date(now.getTime() + h * 3_600_000);
    expect(slaState({ status: "OPEN", slaDueAt: due(5) }, now, 120)).toBe("ok");
    expect(slaState({ status: "OPEN", slaDueAt: due(1) }, now, 120)).toBe("at_risk");
    expect(slaState({ status: "PENDING", slaDueAt: due(-1) }, now, 120)).toBe("breached");
    expect(slaState({ status: "RESOLVED", slaDueAt: due(-1), resolvedAt: due(-2) }, now, 120)).toBe(
      "met",
    );
    expect(slaState({ status: "RESOLVED", slaDueAt: due(-2), resolvedAt: due(-1) }, now, 120)).toBe(
      "breached",
    );
    expect(slaState({ status: "OPEN", slaDueAt: null }, now, 120)).toBe("none");
  });
  it("counts down in words", () => {
    const now = new Date("2026-11-15T12:00:00Z");
    expect(slaCountdown(new Date(now.getTime() + 135 * 60_000), now)).toBe("2 h 15 m left");
    expect(slaCountdown(new Date(now.getTime() - 40 * 60_000), now)).toBe("40 m overdue");
    expect(slaCountdown(new Date(now.getTime() + 3 * 86_400_000), now)).toBe("3 d left");
  });
});

describe("SMS keywords (CASL)", () => {
  it("recognises STOP / START / HELP words, English and French", () => {
    expect(["stop", "STOP.", " Unsubscribe ", "arrêt", "Cancel!"].map(smsKeyword)).toEqual([
      "STOP",
      "STOP",
      "STOP",
      "STOP",
      "STOP",
    ]);
    expect(["start", "UNSTOP", "yes"].map(smsKeyword)).toEqual(["START", "START", "START"]);
    expect(["help", "Aide"].map(smsKeyword)).toEqual(["HELP", "HELP"]);
  });
  it("ignores keywords inside a sentence", () => {
    expect(smsKeyword("Please stop by at 3")).toBeNull();
    expect(smsKeyword("yes please, Tuesday works")).toBeNull();
  });
});

describe("email threading", () => {
  it("finds the ticket number in a reply subject", () => {
    expect(ticketNumberFromSubject("RE: Re: [T-1042] Missed the oven")).toBe(1042);
    expect(ticketNumberFromSubject("Question about my booking")).toBeNull();
  });
  it("strips the quoted history", () => {
    expect(
      stripQuotedReply(
        "Thanks, Tuesday is fine.\n\nOn Mon, Nov 16, 2026 at 9:00 AM Brightnest <support@x> wrote:\n> old text",
      ),
    ).toBe("Thanks, Tuesday is fine.");
    expect(stripQuotedReply("Ok\r\n> quoted\r\nmore")).toBe("Ok\nmore");
  });
});

describe("Twilio webhook signature", () => {
  it("signs the URL followed by the params sorted by name (Twilio's scheme)", () => {
    const params = { To: "+18005551212", From: "+12349013030", Body: "Hi", AccountSid: "AC1" };
    const url = "https://example.com/api/webhooks/twilio/sms?x=1";
    const literal = `${url}AccountSidAC1BodyHiFrom+12349013030To+18005551212`;
    const expected = createHmac("sha1", "12345").update(literal).digest("base64");
    expect(twilioSignature("12345", url, params)).toBe(expected);
    expect(verifyTwilioSignature("12345", url, params, expected)).toBe(true);
    expect(verifyTwilioSignature("12345", url, { ...params, Body: "Hi!" }, expected)).toBe(false);
    expect(verifyTwilioSignature("other", url, params, expected)).toBe(false);
    expect(verifyTwilioSignature("12345", url, params, null)).toBe(false);
  });
});
