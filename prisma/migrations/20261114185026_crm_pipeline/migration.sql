-- CreateEnum
CREATE TYPE "LeadPipeline" AS ENUM ('SALES', 'HIRING');

-- CreateEnum
CREATE TYPE "WalkthroughStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "LeadSource" ADD VALUE 'CAREERS_FORM';

-- AlterEnum
ALTER TYPE "QuoteStatus" ADD VALUE 'SUPERSEDED';

-- DropIndex
DROP INDEX "Lead_status_idx";

-- DropIndex
DROP INDEX "Quote_number_key";

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "addressLine1" TEXT,
ADD COLUMN     "bookingKey" TEXT,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "firstRespondedAt" TIMESTAMPTZ(3),
ADD COLUMN     "pipeline" "LeadPipeline" NOT NULL DEFAULT 'SALES',
ADD COLUMN     "staffId" UUID;

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "discountBps" INTEGER,
ADD COLUMN     "internalNotes" TEXT,
ADD COLUMN     "startDate" DATE,
ADD COLUMN     "templateId" UUID,
ADD COLUMN     "windowStartMinute" INTEGER;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "remindAt" TIMESTAMPTZ(3),
ADD COLUMN     "reminderSentAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "QuoteTemplate" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "frequency" "Frequency" NOT NULL DEFAULT 'ONE_TIME',
    "notes" TEXT,
    "terms" TEXT,
    "lines" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "QuoteTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Walkthrough" (
    "id" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "assigneeId" UUID NOT NULL,
    "status" "WalkthroughStatus" NOT NULL DEFAULT 'SCHEDULED',
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "address" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdById" UUID,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Walkthrough_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Walkthrough_assigneeId_startsAt_idx" ON "Walkthrough"("assigneeId", "startsAt");

-- CreateIndex
CREATE INDEX "Walkthrough_startsAt_idx" ON "Walkthrough"("startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "Lead_bookingKey_key" ON "Lead"("bookingKey");

-- CreateIndex
CREATE INDEX "Lead_pipeline_status_idx" ON "Lead"("pipeline", "status");

-- CreateIndex
CREATE INDEX "Quote_leadId_idx" ON "Quote"("leadId");

-- CreateIndex
CREATE UNIQUE INDEX "Quote_number_version_key" ON "Quote"("number", "version");

-- AddForeignKey
ALTER TABLE "Walkthrough" ADD CONSTRAINT "Walkthrough_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Walkthrough" ADD CONSTRAINT "Walkthrough_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

