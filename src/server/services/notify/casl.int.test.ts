/**
 * CASL for commercial notifications (Phase 21): the Google review request carries the mailing
 * address, a visible unsubscribe link and RFC 8058 headers, and is suppressed once the person has
 * withdrawn marketing consent. Transactional messages are unaffected.
 */
import { readdir, readFile } from "node:fs/promises";

import { afterAll, describe, expect, it, vi } from "vitest";

import { db } from "@/server/db";
import { OUTBOX_DIR } from "@/server/integrations/email";

vi.mock("@/server/jobs/queues", async (orig) => ({
  ...(await orig<typeof import("@/server/jobs/queues")>()),
  enqueue: vi.fn(async () => ({ id: "x" })),
}));

const { notify } = await import("./engine");

const tag = `casl${Date.now()}`;
const clients: string[] = [];
const emailOf = (who: string) => `${tag}-${who}@example.com`;

async function outbox(to: string) {
  const files = (await readdir(OUTBOX_DIR)).filter(
    (f) => f.endsWith(".json") && f.includes(to.replace(/[^a-z0-9@.]/gi, "_")),
  );
  return Promise.all(
    files.map(
      async (f) =>
        JSON.parse(await readFile(`${OUTBOX_DIR}/${f}`, "utf8")) as {
          subject: string;
          text: string;
          html: string;
          headers?: Record<string, string>;
        },
    ),
  );
}

afterAll(async () => {
  await db.notification.deleteMany({ where: { toAddress: { startsWith: tag } } });
  await db.consentRecord.deleteMany({ where: { email: { startsWith: tag } } });
  if (clients.length) await db.client.deleteMany({ where: { id: { in: clients } } });
  await db.$disconnect();
});

describe("CASL commercial notifications", () => {
  const data = {
    job: { service: "Regular clean" },
    review: { url: "https://g.page/r/test/review" },
  };

  it("includes unsubscribe link, one-click headers and mailing address", async () => {
    const client = await db.client.create({
      data: {
        displayName: `${tag} ok`,
        email: emailOf("ok"),
        tags: ["e2e"],
        contacts: { create: { firstName: "Casl", email: emailOf("ok"), isPrimary: true } },
      },
      include: { contacts: true },
    });
    clients.push(client.id);
    const [id] = await notify("review.request", { email: emailOf("ok"), name: "Casl" }, data, {
      channels: ["EMAIL"],
    });
    expect((await db.notification.findUniqueOrThrow({ where: { id: id! } })).status).toBe("SENT");
    const [mail] = await outbox(emailOf("ok"));
    expect(mail?.text).toMatch(
      new RegExp(`Unsubscribe from marketing email: .*/unsubscribe/${client.contacts[0]!.id}\\.`),
    );
    expect(mail?.html).toContain("Unsubscribe");
    expect(mail?.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(mail?.headers?.["List-Unsubscribe"]).toMatch(/\/api\/unsubscribe\//);
    expect(mail?.text).toMatch(/ON|Canada/); // sender's mailing address (BUSINESS_MAILING_ADDRESS)
  });

  it("is suppressed after the person withdrew marketing consent", async () => {
    await db.consentRecord.create({
      data: {
        type: "MARKETING_EMAIL",
        action: "WITHDRAWN",
        email: emailOf("out"),
        source: "unsubscribe-link",
      },
    });
    const [id] = await notify("review.request", { email: emailOf("out"), name: "Out" }, data, {
      channels: ["EMAIL"],
    });
    const n = await db.notification.findUniqueOrThrow({ where: { id: id! } });
    expect(n.status).toBe("SUPPRESSED");
    expect(n.error).toMatch(/CASL/);
    expect(await outbox(emailOf("out"))).toHaveLength(0);
  });
});
