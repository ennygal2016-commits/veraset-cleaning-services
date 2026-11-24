import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { getTimesheet } from "@/server/services/payroll";
import { renderContractorStatement } from "@/server/services/payroll-statement";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The signed-in cleaner's own statement / earnings summary for an approved or exported period. */
export async function GET(_req: Request, { params }: { params: Promise<{ periodId: string }> }) {
  const user = await requirePermission("staffapp.access", {
    api: true,
    resource: "/staff/pay/statements",
  });
  const { periodId } = await params;
  const staff = await db.staff.findUnique({ where: { userId: user.id }, select: { id: true } });
  if (!staff || !/^[0-9a-f-]{36}$/i.test(periodId))
    return new Response("Not found", { status: 404 });
  const sheet = await getTimesheet(periodId, { staffId: staff.id });
  if (!sheet || !["APPROVED", "EXPORTED", "LOCKED", "PAID"].includes(sheet.period.status))
    return new Response("Not available until the period is approved", { status: 404 });
  const out = await renderContractorStatement(sheet, staff.id, { anyEmployment: true });
  if (!out) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(out.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${out.filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
