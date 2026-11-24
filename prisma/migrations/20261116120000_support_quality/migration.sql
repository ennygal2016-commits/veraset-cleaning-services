-- CreateEnum
CREATE TYPE "InsuranceClaimStatus" AS ENUM ('NOT_FILED', 'FILED', 'APPROVED', 'DENIED', 'PAID');

-- AlterTable
ALTER TABLE "ChecklistTemplate" ADD COLUMN     "propertyId" UUID;

-- AlterTable
ALTER TABLE "Incident" ADD COLUMN     "claimStatus" "InsuranceClaimStatus" NOT NULL DEFAULT 'NOT_FILED',
ADD COLUMN     "insurer" TEXT;

-- AlterTable
ALTER TABLE "Inspection" ADD COLUMN     "inspectorUserId" UUID,
ALTER COLUMN "inspectorId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "chatTokenHash" TEXT,
ADD COLUMN     "contactEmail" TEXT,
ADD COLUMN     "contactName" TEXT,
ADD COLUMN     "contactPhone" TEXT,
ADD COLUMN     "lastMessageAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "TicketMessage" ADD COLUMN     "channel" "TicketChannel",
ADD COLUMN     "deliveryStatus" TEXT,
ADD COLUMN     "externalId" TEXT,
ADD COLUMN     "toAddress" TEXT;

-- CreateTable
CREATE TABLE "SmsOptOut" (
    "phone" TEXT NOT NULL,
    "keyword" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "optedOutAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SmsOptOut_pkey" PRIMARY KEY ("phone")
);

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_chatTokenHash_key" ON "Ticket"("chatTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "TicketMessage_externalId_key" ON "TicketMessage"("externalId");


-- Inbox ordering by latest activity (backfill from the newest message)
CREATE INDEX "Ticket_lastMessageAt_idx" ON "Ticket"("lastMessageAt");
UPDATE "Ticket" t SET "lastMessageAt" = COALESCE((SELECT MAX(m."createdAt") FROM "TicketMessage" m WHERE m."ticketId" = t."id"), t."createdAt");
