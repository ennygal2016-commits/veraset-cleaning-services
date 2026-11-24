/**
 * Supply cost per visit. Estimated = the service's usage estimates × current item cost
 * (lib/inventory estimateCostCents); recorded = JOB_USAGE movements on the visit at their cost.
 * Per service: visits, estimated cost per visit, and the share of revenue (pre-tax) it represents.
 */
import "server-only";

import { estimateCostCents } from "@/lib/inventory";
import { db } from "@/server/db";

export async function costPerJobReport(days = 30, now = new Date()) {
  const since = new Date(now.getTime() - days * 86_400_000);
  const [jobs, estimates, usage, services] = await Promise.all([
    db.job.findMany({
      where: {
        deletedAt: null,
        completedAt: { gte: since, lte: now },
        status: { in: ["COMPLETED", "INVOICED", "PAID"] },
      },
      orderBy: { completedAt: "desc" },
      take: 2000,
      select: {
        id: true,
        number: true,
        serviceId: true,
        completedAt: true,
        subtotalCents: true,
        surchargeCents: true,
        discountCents: true,
        client: { select: { displayName: true } },
      },
    }),
    db.serviceSupplyEstimate.findMany({
      include: { item: { select: { name: true, unit: true, unitCostCents: true } } },
    }),
    db.stockMovement.findMany({
      where: { reason: "JOB_USAGE", jobId: { not: null }, occurredAt: { gte: since } },
      select: {
        jobId: true,
        quantity: true,
        unitCostCents: true,
        item: { select: { unitCostCents: true } },
      },
    }),
    db.service.findMany({ where: { deletedAt: null }, select: { id: true, name: true } }),
  ]);
  const perService = new Map<string, number>();
  for (const s of services)
    perService.set(
      s.id,
      estimateCostCents(
        estimates
          .filter((e) => e.serviceId === s.id)
          .map((e) => ({ milliUnits: e.milliUnits, unitCostCents: e.item.unitCostCents })),
      ),
    );
  const recorded = new Map<string, number>();
  for (const m of usage)
    recorded.set(
      m.jobId!,
      (recorded.get(m.jobId!) ?? 0) + -m.quantity * (m.unitCostCents ?? m.item.unitCostCents),
    );
  const rows = jobs.map((j) => {
    const revenue = Math.max(0, j.subtotalCents + j.surchargeCents - j.discountCents);
    const est = perService.get(j.serviceId) ?? 0;
    return {
      id: j.id,
      number: j.number,
      client: j.client.displayName,
      serviceId: j.serviceId,
      completedAt: j.completedAt!,
      revenueCents: revenue,
      estimatedCents: est,
      recordedCents: recorded.get(j.id) ?? null,
    };
  });
  const summary = services
    .map((s) => {
      const list = rows.filter((r) => r.serviceId === s.id);
      const revenue = list.reduce((a, r) => a + r.revenueCents, 0);
      const est = perService.get(s.id) ?? 0;
      return {
        serviceId: s.id,
        service: s.name,
        visits: list.length,
        estimatePerVisitCents: est,
        estimatedTotalCents: est * list.length,
        recordedTotalCents: list.reduce((a, r) => a + (r.recordedCents ?? 0), 0),
        revenueCents: revenue,
        pctOfRevenue: revenue ? Math.round(((est * list.length) / revenue) * 1000) / 10 : null,
        hasEstimates: estimates.some((e) => e.serviceId === s.id),
      };
    })
    .filter((s) => s.visits > 0 || s.hasEstimates);
  return { days, rows, summary, estimates, services };
}
