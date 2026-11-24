/**
 * Inventory & keys against the real database (Phase 16 "done when"): a cleaner's supply request is
 * approved and issued, stock drops at the source (never below zero) and lands in their van, the item
 * shows as low stock; a key sign-out (with signature) shows in the key history, keys out > 24 h alert
 * once, and offboarding can't tick "keys" while they're held. Also: purchase order receive.
 */
import { deflateSync } from "node:zlib";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ROLE_PERMISSIONS, type Permission } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { toggleChecklist } from "@/server/services/staff/hr";

import { stockOverview } from "./catalog";
import { alertOverdueKeys, createKey, keyDetail, moveKey } from "./keys";
import { receivePurchaseOrder, savePurchaseOrder, sendPurchaseOrder } from "./purchasing";
import { createSupplyRequest, decideSupplyRequest, issueSupplyRequest } from "./requests";
import { recordMovement } from "./stock";

const tag = `inv${Date.now()}`;
let office: { id: string; permissions: Set<Permission> };
let cleaner: { userId: string; staffId: string; permissions: Set<Permission> };
let itemId: string | undefined;
let whId: string | undefined;
let vanId: string | undefined;
let clientId: string | undefined;
let keyId: string | undefined;
let checklistId: string | undefined;
const requestIds: string[] = [];
const poIds: string[] = [];

/** A real PNG (a scribble-sized gradient) as the signature pad would send it. */
function signature() {
  const crcT = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcT[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (t: string, d: Buffer) => {
    const l = Buffer.alloc(4);
    l.writeUInt32BE(d.length);
    const td = Buffer.concat([Buffer.from(t), d]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([l, td, c]);
  };
  const w = 120,
    h = 40;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      raw.set([(x * 7) & 255, (y * 13) & 255, (x * y) & 255], y * (w * 3 + 1) + 1 + x * 3);
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 0 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

beforeAll(async () => {
  const owner = await db.user.findFirstOrThrow({
    where: { roles: { some: { role: { key: "OWNER" } } } },
    select: { id: true },
  });
  office = { id: owner.id, permissions: new Set(ROLE_PERMISSIONS.OWNER) };
  const ana = await db.staff.findFirstOrThrow({
    where: { firstName: "Ana", lastName: "Popescu" },
    select: { id: true, userId: true },
  });
  cleaner = { userId: ana.userId, staffId: ana.id, permissions: new Set(ROLE_PERMISSIONS.CLEANER) };
  whId = (await db.stockLocation.create({ data: { name: `WH ${tag}`, type: "WAREHOUSE" } })).id;
  // A van for the test only, tied to Ana unless she already has one (then supplies go to hers).
  const existingVan = await db.stockLocation.findFirst({
    where: { staffId: ana.id, active: true },
  });
  vanId =
    existingVan?.id ??
    (await db.stockLocation.create({ data: { name: `Van ${tag}`, type: "VAN", staffId: ana.id } }))
      .id;
  itemId = (
    await db.inventoryItem.create({
      data: {
        sku: `T-${tag}`.slice(0, 30).toUpperCase(),
        name: `Glass cleaner ${tag}`,
        category: "Chemicals",
        unit: "bottle",
        unitCostCents: 650,
        reorderPoint: 5,
        reorderQty: 12,
      },
    })
  ).id;
  expect(
    (await recordMovement(office, { kind: "receive", itemId, locationId: whId, quantity: 7 })).ok,
  ).toBe(true);
  const c = await db.client.create({
    data: {
      displayName: `Keys ${tag}`,
      properties: {
        create: { line1: "5 Key St", city: "Sudbury", postalCode: "P3A 1A1", fsa: "P3A" },
      },
    },
    include: { properties: true },
  });
  clientId = c.id;
});

afterAll(async () => {
  if (itemId) {
    await db.supplyRequest.deleteMany({ where: { id: { in: requestIds } } });
    await db.stockMovement.deleteMany({ where: { itemId } });
    await db.purchaseOrder.deleteMany({ where: { id: { in: poIds } } });
    await db.stockLevel.deleteMany({ where: { itemId } });
    await db.inventoryItem.deleteMany({ where: { id: itemId } });
  }
  if (whId) await db.stockLocation.deleteMany({ where: { id: whId } });
  if (vanId) await db.stockLocation.deleteMany({ where: { id: vanId, name: { contains: tag } } });
  if (keyId) await db.keyRecord.deleteMany({ where: { id: keyId } });
  if (checklistId) await db.staffChecklistItem.deleteMany({ where: { id: checklistId } });
  if (clientId) {
    await db.property.deleteMany({ where: { clientId } });
    await db.client.deleteMany({ where: { id: clientId } });
  }
  await db.$disconnect();
});

const level = async (locationId: string) =>
  (
    await db.stockLevel.findUnique({
      where: { itemId_locationId: { itemId: itemId!, locationId } },
    })
  )?.quantity ?? 0;

describe("supply request → approve → issue → stock drops → low stock", () => {
  it("runs the flow", async () => {
    const before = await level(vanId!);
    const r = await createSupplyRequest(cleaner.userId, cleaner.permissions, {
      lines: [{ itemId: itemId!, quantity: 3 }],
      note: "Out of glass cleaner",
    });
    expect(r).toMatchObject({ ok: true, id: expect.any(String) });
    requestIds.push(r.ok ? r.id! : "");
    expect(
      await decideSupplyRequest(office, { requestId: r.ok ? r.id! : "", approve: false }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("reason") });
    expect(await issueSupplyRequest(office, requestIds[0]!, whId!)).toMatchObject({
      ok: false,
      error: expect.stringContaining("Approve"),
    });
    expect(
      (await decideSupplyRequest(office, { requestId: requestIds[0]!, approve: true })).ok,
    ).toBe(true);
    expect(await issueSupplyRequest(office, requestIds[0]!, whId!)).toMatchObject({
      ok: true,
      message: expect.stringContaining("issued to Ana"),
    });
    expect(await level(whId!)).toBe(4);
    expect(await level(vanId!)).toBe(before + 3);
    const req = await db.supplyRequest.findUniqueOrThrow({ where: { id: requestIds[0] } });
    expect(req).toMatchObject({ status: "ISSUED", fromLocationId: whId });
    expect(
      await db.stockMovement.count({ where: { supplyRequestId: req.id, reason: "ISSUE" } }),
    ).toBe(2);
    expect(await issueSupplyRequest(office, requestIds[0]!, whId!)).toMatchObject({ ok: false });

    // 4 left on the shelf (vans don't count), reorder point 5 → low stock.
    const row = (await stockOverview({ low: true, q: tag })).rows.find((x) => x.id === itemId);
    expect(row).toMatchObject({ available: 4, low: true });
    expect(row!.byLocation[whId!]).toBe(4);
  });

  it("never issues more than is on hand (nothing moves)", async () => {
    const r = await createSupplyRequest(cleaner.userId, cleaner.permissions, {
      lines: [{ itemId: itemId!, quantity: 10 }],
    });
    requestIds.push(r.ok ? r.id! : "");
    await decideSupplyRequest(office, { requestId: requestIds[1]!, approve: true });
    expect(await issueSupplyRequest(office, requestIds[1]!, whId!)).toMatchObject({
      ok: false,
      error: expect.stringContaining("Only 4 on hand"),
    });
    expect(await level(whId!)).toBe(4);
    expect(
      (await db.supplyRequest.findUniqueOrThrow({ where: { id: requestIds[1] } })).status,
    ).toBe("APPROVED");
    expect(
      await recordMovement(office, {
        kind: "adjust",
        itemId: itemId!,
        locationId: whId!,
        quantity: -1,
        note: "",
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("reason") });
  });

  it("a purchase order received in full adds stock and closes", async () => {
    const supplier = await db.supplier.findFirstOrThrow({ select: { id: true } });
    const po = await savePurchaseOrder(office, {
      supplierId: supplier.id,
      lines: [{ itemId: itemId!, quantity: 12, unitCost: 6.25 }],
    });
    if (!po.ok) throw new Error(po.error);
    poIds.push(po.id!);
    expect((await sendPurchaseOrder(office, po.id!)).ok).toBe(true);
    const line = await db.purchaseOrderLine.findFirstOrThrow({ where: { purchaseOrderId: po.id } });
    expect(
      await receivePurchaseOrder(office, {
        id: po.id!,
        locationId: whId!,
        received: { [line.id]: 12 },
      }),
    ).toMatchObject({ ok: true, message: expect.stringContaining("in full") });
    expect(await level(whId!)).toBe(16);
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).status).toBe(
      "RECEIVED",
    );
    expect(
      (await db.inventoryItem.findUniqueOrThrow({ where: { id: itemId } })).unitCostCents,
    ).toBe(625);
  });
});

describe("key register", () => {
  it("sign-out with a signature shows in the history; overdue alert once; offboarding blocked; sign-in", async () => {
    const prop = await db.property.findFirstOrThrow({ where: { clientId } });
    const k = await createKey(office, { propertyId: prop.id, description: "1 house key" });
    expect(k).toMatchObject({ ok: true, message: expect.stringMatching(/^Key K-\d{4,} added/) });
    keyId = k.ok ? k.id! : undefined;

    expect(
      await moveKey(office, {
        keyId: keyId!,
        action: "out",
        staffId: cleaner.staffId,
        signedName: "Ana Popescu",
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("sign") });
    expect(
      await moveKey(office, {
        keyId: keyId!,
        action: "out",
        staffId: cleaner.staffId,
        signature: signature(),
        signedName: "Ana Popescu",
        note: "For tomorrow's 9:00",
      }),
    ).toMatchObject({ ok: true, message: expect.stringContaining("signed out to Ana") });
    expect(
      await moveKey(office, {
        keyId: keyId!,
        action: "out",
        staffId: cleaner.staffId,
        signature: signature(),
        signedName: "Ana",
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("already out") });
    const detail = await keyDetail(keyId!);
    expect(detail).toMatchObject({ status: "CHECKED_OUT", holder: { id: cleaner.staffId } });
    expect(detail!.movements[0]).toMatchObject({
      type: "CHECK_OUT",
      signedName: "Ana Popescu",
      staff: { firstName: "Ana" },
      recordedById: office.id,
    });
    expect(detail!.movements[0]!.signatureUrl).toBeTruthy();

    // Out more than 24 h: one alert, not repeated.
    await db.keyRecord.update({
      where: { id: keyId },
      data: { checkedOutAt: new Date(Date.now() - 25 * 3_600_000) },
    });
    expect(await alertOverdueKeys()).toBeGreaterThanOrEqual(1);
    expect(
      (await db.keyRecord.findUniqueOrThrow({ where: { id: keyId } })).overdueAlertedAt,
    ).not.toBeNull();
    const again = await db.keyRecord.count({ where: { id: keyId, overdueAlertedAt: null } });
    expect(again).toBe(0);

    // Offboarding can't tick "keys" while she holds one.
    checklistId = (
      await db.staffChecklistItem.upsert({
        where: { staffId_list_key: { staffId: cleaner.staffId, list: "OFFBOARDING", key: "keys" } },
        create: {
          staffId: cleaner.staffId,
          list: "OFFBOARDING",
          key: "keys",
          label: "Recover client keys",
        },
        update: {},
      })
    ).id;
    expect(await toggleChecklist(office, checklistId, true)).toMatchObject({
      ok: false,
      error: expect.stringContaining("Still holding"),
    });

    expect(
      (
        await moveKey(office, {
          keyId: keyId!,
          action: "in",
          signature: signature(),
          signedName: "Ana Popescu",
        })
      ).ok,
    ).toBe(true);
    const back = await db.keyRecord.findUniqueOrThrow({ where: { id: keyId } });
    expect(back).toMatchObject({ status: "IN_OFFICE", holderStaffId: null, checkedOutAt: null });
    expect((await keyDetail(keyId!))!.movements.map((m) => m.type)).toEqual([
      "CHECK_IN",
      "CHECK_OUT",
      "RECEIVED_FROM_CLIENT",
    ]);
  });
});
