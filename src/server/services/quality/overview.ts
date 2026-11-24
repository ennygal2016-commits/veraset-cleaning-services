/** Quality overview: inspection average, open incidents, re-clean rate, low ratings needing follow-up. */
import "server-only";

import { db } from "@/server/db";

export async function qualityOverview(now = new Date()) {
  const d30 = new Date(now.getTime() - 30 * 86_400_000);
  const d90 = new Date(now.getTime() - 90 * 86_400_000);
  const [inspections, openIncidents, incidentCost, completed, recleans, lowRatings] =
    await Promise.all([
      db.inspection.aggregate({
        where: { deletedAt: null, inspectedAt: { gte: d90 } },
        _avg: { score: true },
        _count: true,
      }),
      db.incident.count({ where: { deletedAt: null, status: { not: "RESOLVED" } } }),
      db.incident.aggregate({
        where: { deletedAt: null, status: { not: "RESOLVED" } },
        _sum: { estimatedCostCents: true },
      }),
      db.job.count({ where: { deletedAt: null, isReclean: false, completedAt: { gte: d30 } } }),
      db.job.count({ where: { deletedAt: null, isReclean: true, createdAt: { gte: d30 } } }),
      db.job.findMany({
        where: { deletedAt: null, rating: { lte: 3 }, ratedAt: { gte: d30 } },
        orderBy: { ratedAt: "desc" },
        take: 20,
        select: {
          id: true,
          number: true,
          rating: true,
          ratingComment: true,
          ratedAt: true,
          client: { select: { displayName: true } },
          recleans: { select: { id: true } },
          tickets: {
            where: { deletedAt: null },
            take: 1,
            orderBy: { createdAt: "desc" },
            select: { id: true, number: true, status: true },
          },
        },
      }),
    ]);
  return {
    inspectionAvg: inspections._avg.score === null ? null : Math.round(inspections._avg.score),
    inspections: inspections._count,
    openIncidents,
    openIncidentCostCents: incidentCost._sum.estimatedCostCents ?? 0,
    recleanRatePct: completed ? Math.round((recleans / completed) * 1000) / 10 : 0,
    recleans,
    lowRatings,
  };
}
