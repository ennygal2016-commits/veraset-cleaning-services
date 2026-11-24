/**
 * Late check-in watcher (worker, every 5 min): a visit with no check-in N minutes after its window
 * starts (Setting booking.lateCheckInMinutes, default 15) alerts the office once (lateAlertedAt).
 */
import { db } from "@/server/db";
import { notifyLateCheckin } from "@/server/services/notify/office-events";

export async function lateGraceMinutes() {
  const row = await db.setting.findUnique({ where: { key: "booking" } });
  const n = Number((row?.value as { lateCheckInMinutes?: unknown } | null)?.lateCheckInMinutes);
  return Number.isFinite(n) && n >= 0 ? n : 15;
}

export async function flagLateCheckIns(now = new Date()) {
  const grace = await lateGraceMinutes();
  const late = await db.job.findMany({
    where: {
      status: { in: ["CONFIRMED", "SCHEDULED", "EN_ROUTE"] },
      checkedInAt: null,
      lateAlertedAt: null,
      windowStart: {
        lte: new Date(now.getTime() - grace * 60_000),
        gte: new Date(now.getTime() - 12 * 3_600_000),
      },
    },
    select: {
      id: true,
      number: true,
      windowStart: true,
      windowEnd: true,
      status: true,
      client: { select: { displayName: true } },
      property: { select: { line1: true } },
      assignments: {
        where: { draft: null },
        select: { staff: { select: { firstName: true, phone: true } } },
      },
    },
  });
  for (const j of late) {
    // Claim the alert first so two watcher runs never alert twice.
    const { count } = await db.job.updateMany({
      where: { id: j.id, lateAlertedAt: null },
      data: { lateAlertedAt: now },
    });
    if (!count) continue;
    const mins = Math.round((now.getTime() - j.windowStart.getTime()) / 60_000);
    const team =
      j.assignments
        .map((a) => `${a.staff.firstName}${a.staff.phone ? ` (${a.staff.phone})` : ""}`)
        .join(", ") || "no one assigned";
    await notifyLateCheckin({
      id: j.id,
      number: j.number,
      client: `${j.client.displayName} (${mins} min, ${j.status === "EN_ROUTE" ? "on the way" : "no check-in"})`,
      windowStart: j.windowStart,
      windowEnd: j.windowEnd,
      team,
    });
  }
  return late.length;
}
