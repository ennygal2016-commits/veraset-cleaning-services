/** Suppliers, supplies with stock per location, equipment, a purchase order. (Keys are seeded with clients.) */
import type { PrismaClient } from "@prisma/client";

import { dbDate, int, shiftDay, torontoToday } from "./util";

const ITEMS = [
  ["CHM-001", "All-purpose cleaner (concentrate)", "Chemicals", "4 L jug", 2400, 6, 0],
  ["CHM-002", "Glass & mirror cleaner", "Chemicals", "946 mL bottle", 650, 12, 0],
  ["CHM-003", "Bathroom descaler", "Chemicals", "946 mL bottle", 890, 10, 0],
  ["CHM-004", "Degreaser (kitchen)", "Chemicals", "946 mL bottle", 975, 8, 0],
  ["CHM-005", "Unscented multi-surface", "Chemicals", "946 mL bottle", 720, 8, 0],
  ["CHM-006", "Disinfectant (DIN registered)", "Chemicals", "4 L jug", 3800, 4, 0],
  ["CLO-001", "Microfibre cloths (colour-coded)", "Cloths & pads", "pack of 24", 2900, 6, 1],
  ["CLO-002", "Scrub pads, non-scratch", "Cloths & pads", "pack of 10", 850, 10, 1],
  ["CLO-003", "Mop heads (flat microfibre)", "Cloths & pads", "pack of 6", 3200, 4, 1],
  ["BAG-001", 'Garbage bags, 26" × 36"', "Bags & liners", "box of 100", 2100, 5, 1],
  ["PPE-001", "Nitrile gloves (M)", "Safety", "box of 100", 1450, 8, 1],
  ["PPE-002", "Shoe covers", "Safety", "box of 100", 1200, 6, 1],
] as const;

export async function seedInventory(db: PrismaClient, ctx: { staffIds: string[]; jobId: string }) {
  const today = torontoToday();
  const [chemSupplier, goodsSupplier] = await Promise.all([
    db.supplier.create({
      data: {
        name: "Northern Janitorial Supply",
        contactName: "Accounts desk",
        email: "orders@gta-janitorial.example.com",
        phone: "+19055550110",
        website: "https://gta-janitorial.example.com",
      },
    }),
    db.supplier.create({
      data: {
        name: "CleanPro Wholesale",
        contactName: "Sales",
        email: "sales@cleanpro.example.com",
        phone: "+14165550177",
      },
    }),
  ]);

  const [warehouse, van1, van2] = await Promise.all([
    db.stockLocation.create({ data: { name: "Main warehouse", type: "WAREHOUSE" } }),
    db.stockLocation.create({ data: { name: "Van 1", type: "VAN", staffId: ctx.staffIds[0] } }),
    db.stockLocation.create({ data: { name: "Van 2", type: "VAN", staffId: ctx.staffIds[1] } }),
  ]);

  const items = [];
  for (const [sku, name, category, unit, cost, reorder, supplierIdx] of ITEMS) {
    const item = await db.inventoryItem.create({
      data: {
        sku,
        name,
        category,
        unit,
        unitCostCents: cost,
        reorderPoint: reorder,
        reorderQty: reorder * 2,
        supplierId: supplierIdx === 0 ? chemSupplier.id : goodsSupplier.id,
        sdsUrl: category === "Chemicals" ? `https://example.com/sds/${sku}.pdf` : null,
      },
    });
    items.push(item);
    // Received into the warehouse, then issued to vans. Two items end below reorder point (low-stock alerts).
    const received = sku === "CHM-002" || sku === "PPE-001" ? reorder + 2 : reorder * 3 + int(0, 6);
    const toVan1 = int(1, 3);
    const toVan2 = sku === "CHM-002" || sku === "PPE-001" ? 3 : int(1, 3);
    await db.stockMovement.createMany({
      data: [
        {
          itemId: item.id,
          locationId: warehouse.id,
          quantity: received,
          reason: "PURCHASE",
          unitCostCents: cost,
          occurredAt: new Date(`${shiftDay(today, -30)}T14:00:00Z`),
        },
        {
          itemId: item.id,
          locationId: warehouse.id,
          quantity: -(toVan1 + toVan2),
          reason: "ISSUE",
          occurredAt: new Date(`${shiftDay(today, -20)}T13:00:00Z`),
        },
        {
          itemId: item.id,
          locationId: van1.id,
          quantity: toVan1,
          reason: "ISSUE",
          staffId: ctx.staffIds[0],
          occurredAt: new Date(`${shiftDay(today, -20)}T13:00:00Z`),
        },
        {
          itemId: item.id,
          locationId: van2.id,
          quantity: toVan2,
          reason: "ISSUE",
          staffId: ctx.staffIds[1],
          occurredAt: new Date(`${shiftDay(today, -20)}T13:00:00Z`),
        },
      ],
    });
    await db.stockLevel.createMany({
      data: [
        { itemId: item.id, locationId: warehouse.id, quantity: received - toVan1 - toVan2 },
        { itemId: item.id, locationId: van1.id, quantity: toVan1 },
        { itemId: item.id, locationId: van2.id, quantity: toVan2 },
      ],
    });
  }
  // A job-usage movement (cost-per-job estimate)
  await db.stockMovement.create({
    data: {
      itemId: items[0]!.id,
      locationId: van1.id,
      quantity: -1,
      reason: "JOB_USAGE",
      jobId: ctx.jobId,
      staffId: ctx.staffIds[0],
    },
  });
  await db.stockLevel.update({
    where: { itemId_locationId: { itemId: items[0]!.id, locationId: van1.id } },
    data: { quantity: { decrement: 1 } },
  });

  const equipment: [string, string, string, "AVAILABLE" | "ISSUED" | "IN_REPAIR", number | null][] =
    [
      ["VAC-1001", "Miele Complete C3 vacuum", "Vacuum", "ISSUED", 0],
      ["VAC-1002", "Miele Complete C3 vacuum", "Vacuum", "ISSUED", 1],
      ["VAC-1003", "Sebo backpack vacuum", "Vacuum", "AVAILABLE", null],
      ["STM-2001", "Dupray Neat steam cleaner", "Steamer", "ISSUED", 2],
      ["STM-2002", "Dupray Neat steam cleaner", "Steamer", "IN_REPAIR", null],
      ["LAD-3001", "3-step folding ladder", "Ladder", "AVAILABLE", null],
    ];
  for (const [serial, name, type, status, holder] of equipment) {
    await db.equipment.create({
      data: {
        serialNumber: serial,
        name,
        type,
        status,
        holderStaffId: holder === null ? null : ctx.staffIds[holder],
        locationId: holder === null ? warehouse.id : null,
        purchasedOn: dbDate(shiftDay(today, -int(100, 700))),
        costCents: type === "Vacuum" ? 54900 : type === "Steamer" ? 89900 : 7900,
        lastServicedOn: dbDate(shiftDay(today, -int(10, 120))),
        maintenanceLog:
          status === "IN_REPAIR"
            ? [{ date: shiftDay(today, -2), note: "Not heating — sent for repair" }]
            : [],
      },
    });
  }

  const lowItems = items.filter((i) => i.sku === "CHM-002" || i.sku === "PPE-001");
  await db.purchaseOrder.create({
    data: {
      number: "PO-0001",
      supplierId: chemSupplier.id,
      status: "SENT",
      orderedAt: new Date(),
      expectedOn: dbDate(shiftDay(today, 4)),
      totalCents: lowItems.reduce((s, i) => s + i.unitCostCents * i.reorderQty, 0),
      lines: {
        create: lowItems.map((i) => ({
          itemId: i.id,
          quantity: i.reorderQty,
          unitCostCents: i.unitCostCents,
        })),
      },
    },
  });

  // Phase 16: numbering continues from the seeded data; usage estimates; one key out > 24 h; a request waiting.
  // Tags are K-NNNN; continue after the highest one (the seed doesn't start at 1).
  const lastTag = Math.max(
    0,
    ...(await db.keyRecord.findMany({ select: { tag: true } })).map(
      (k) => Number(k.tag.replace(/\D/g, "")) || 0,
    ),
  );
  await db.numberSequence.createMany({
    data: [
      { key: "purchase_order", value: 1 },
      { key: "key", value: lastTag },
    ],
    skipDuplicates: true,
  });
  const regular = await db.service.findFirst({
    where: { slug: "regular-cleaning" },
    select: { id: true },
  });
  const deep = await db.service.findFirst({
    where: { slug: "deep-cleaning" },
    select: { id: true },
  });
  const bySku = new Map(items.map((i) => [i.sku, i.id]));
  const est = (serviceId: string | undefined, rows: [string, number][]) =>
    serviceId
      ? rows.flatMap(([sku, milliUnits]) =>
          bySku.get(sku) ? [{ serviceId, itemId: bySku.get(sku)!, milliUnits }] : [],
        )
      : [];
  await db.serviceSupplyEstimate.createMany({
    data: [
      ...est(regular?.id, [
        ["CHM-001", 60],
        ["CHM-002", 150],
        ["CHM-003", 120],
        ["CLO-001", 40],
        ["BAG-001", 30],
        ["PPE-001", 40],
      ]),
      ...est(deep?.id, [
        ["CHM-001", 150],
        ["CHM-002", 300],
        ["CHM-003", 300],
        ["CHM-004", 250],
        ["CLO-001", 80],
        ["CLO-002", 200],
        ["BAG-001", 60],
        ["PPE-001", 80],
      ]),
    ],
  });
  const key = await db.keyRecord.findFirst({
    where: { status: "IN_OFFICE" },
    orderBy: { tag: "asc" },
    select: { id: true },
  });
  if (key && ctx.staffIds[0]) {
    const out = new Date(Date.now() - 30 * 3_600_000);
    await db.keyRecord.update({
      where: { id: key.id },
      data: { status: "CHECKED_OUT", holderStaffId: ctx.staffIds[0], checkedOutAt: out },
    });
    await db.keyMovement.create({
      data: {
        keyId: key.id,
        type: "CHECK_OUT",
        staffId: ctx.staffIds[0],
        occurredAt: out,
        signedName: "Signed on paper (seed)",
        note: "For the morning visit",
      },
    });
  }
  return { items: items.length, equipment: equipment.length };
}
