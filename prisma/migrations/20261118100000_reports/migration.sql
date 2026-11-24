-- CreateEnum
CREATE TYPE "ReportFrequency" AS ENUM ('WEEKLY', 'MONTHLY');

-- CreateTable
CREATE TABLE "AdSpend" (
    "id" UUID NOT NULL,
    "month" DATE NOT NULL,
    "source" "LeadSource" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,

    CONSTRAINT "AdSpend_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportSchedule" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "reportKey" TEXT NOT NULL,
    "params" JSONB NOT NULL DEFAULT '{}',
    "frequency" "ReportFrequency" NOT NULL,
    "weekday" INTEGER,
    "monthDay" INTEGER,
    "hour" INTEGER NOT NULL DEFAULT 7,
    "recipientIds" UUID[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "nextRunAt" TIMESTAMPTZ(3) NOT NULL,
    "lastRunAt" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ReportSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportRun" (
    "id" UUID NOT NULL,
    "scheduleId" UUID NOT NULL,
    "slotAt" TIMESTAMPTZ(3) NOT NULL,
    "fromYmd" TEXT NOT NULL,
    "toYmd" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "sentTo" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AdSpend_month_source_key" ON "AdSpend"("month", "source");

-- CreateIndex
CREATE INDEX "ReportSchedule_active_nextRunAt_idx" ON "ReportSchedule"("active", "nextRunAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReportRun_scheduleId_slotAt_key" ON "ReportRun"("scheduleId", "slotAt");

-- AddForeignKey
ALTER TABLE "ReportRun" ADD CONSTRAINT "ReportRun_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "ReportSchedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ─── Report views (Phase 19) ─────────────────────────────────────────────────
-- Invoice lines of issued invoices (not draft/void) with the invoice discount allocated pro rata
-- (remainder on the largest line, so per-invoice net = subtotal − discount exactly), plus the
-- service, city (job property, else the client's first property) and client type.
CREATE VIEW report_invoice_lines AS
WITH base AS (
  SELECT il.id AS line_id, i.id AS invoice_id, i."clientId" AS client_id, i.status::text AS status,
         i."issueDate" AS issue_date, (i."paidAt" AT TIME ZONE 'America/Toronto')::date AS paid_day,
         i."subtotalCents" AS inv_subtotal, i."discountCents" AS inv_discount,
         il."totalCents" AS line_total, il.kind::text AS kind, il."jobId" AS job_id,
         COALESCE(il."serviceId", j."serviceId") AS service_id,
         COALESCE(p."cityId", cp.city_id) AS city_id,
         c.type::text AS client_type,
         row_number() OVER (PARTITION BY i.id ORDER BY il."totalCents" DESC, il.id) AS rn
  FROM "InvoiceLine" il
  JOIN "Invoice" i ON i.id = il."invoiceId"
  JOIN "Client" c ON c.id = i."clientId"
  LEFT JOIN "Job" j ON j.id = il."jobId"
  LEFT JOIN "Property" p ON p.id = j."propertyId"
  LEFT JOIN LATERAL (
    SELECT p2."cityId" AS city_id FROM "Property" p2
    WHERE p2."clientId" = c.id AND p2."deletedAt" IS NULL ORDER BY p2."createdAt" LIMIT 1
  ) cp ON true
  WHERE i."deletedAt" IS NULL AND i.status NOT IN ('DRAFT', 'VOID')
), alloc AS (
  SELECT base.*,
         line_total - CASE WHEN inv_subtotal <> 0 THEN floor(line_total::numeric * inv_discount / inv_subtotal)::int ELSE 0 END AS share
  FROM base
)
SELECT line_id, invoice_id, client_id, status, issue_date, paid_day, kind, job_id, service_id, city_id, client_type,
       share + CASE WHEN rn = 1 THEN (inv_subtotal - inv_discount) - sum(share) OVER (PARTITION BY invoice_id) ELSE 0 END AS net_cents
FROM alloc;

-- Jobs with worked labour minutes (closed, non-rejected time entries), rating and re-clean flag.
CREATE VIEW report_job_facts AS
SELECT j.id AS job_id, j.number, j."clientId" AS client_id, j."serviceId" AS service_id, p."cityId" AS city_id,
       c.type::text AS client_type, j."serviceDate" AS service_day, j.status::text AS status,
       (j.status IN ('COMPLETED', 'INVOICED', 'PAID')) AS done,
       j."estimatedMinutes" AS estimated_minutes, j."teamSize" AS team_size,
       COALESCE(t.worked, 0) AS actual_minutes, COALESCE(t.crew, 0) AS crew,
       (j."totalCents" - j."taxCents") AS net_cents, j.rating,
       (j."ratedAt" AT TIME ZONE 'America/Toronto')::date AS rated_day,
       j."isReclean" AS is_reclean, j."planId" AS plan_id
FROM "Job" j
JOIN "Client" c ON c.id = j."clientId"
LEFT JOIN "Property" p ON p.id = j."propertyId"
LEFT JOIN (
  SELECT "jobId",
         sum(GREATEST(0, floor(EXTRACT(EPOCH FROM ("clockOutAt" - "clockInAt")) / 60) - "breakMinutes"))::int AS worked,
         count(DISTINCT "staffId")::int AS crew
  FROM "TimeEntry"
  WHERE "deletedAt" IS NULL AND "clockOutAt" IS NOT NULL AND status <> 'REJECTED' AND "jobId" IS NOT NULL
  GROUP BY "jobId"
) t ON t."jobId" = j.id
WHERE j."deletedAt" IS NULL;

-- Heavy: client × month activity (completed, non-re-clean visits) for retention cohorts.
-- Refreshed nightly (worker "reports.refresh") and from the Reports page.
CREATE MATERIALIZED VIEW report_client_months AS
SELECT j."clientId" AS client_id, date_trunc('month', j."serviceDate")::date AS month,
       count(*)::int AS jobs, sum(j."totalCents" - j."taxCents")::bigint AS net_cents
FROM "Job" j
WHERE j."deletedAt" IS NULL AND j.status IN ('COMPLETED', 'INVOICED', 'PAID') AND NOT j."isReclean"
GROUP BY 1, 2;
CREATE UNIQUE INDEX report_client_months_pk ON report_client_months (client_id, month);
