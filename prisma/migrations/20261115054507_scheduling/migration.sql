-- CreateEnum
CREATE TYPE "AssignmentDraft" AS ENUM ('ADD', 'REMOVE');

-- CreateEnum
CREATE TYPE "ShiftClaimStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- AlterTable
ALTER TABLE "Assignment" ADD COLUMN     "draft" "AssignmentDraft",
ADD COLUMN     "overrideReason" TEXT,
ADD COLUMN     "publishedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "lateAlertedAt" TIMESTAMPTZ(3),
ADD COLUMN     "openShift" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "openShiftPostedAt" TIMESTAMPTZ(3),
ADD COLUMN     "pendingMinutes" INTEGER,
ADD COLUMN     "pendingWindowEnd" TIMESTAMPTZ(3),
ADD COLUMN     "pendingWindowStart" TIMESTAMPTZ(3),
ADD COLUMN     "planException" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "JobStatusEvent" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "fromStatus" "JobStatus",
    "toStatus" "JobStatus" NOT NULL,
    "actorId" UUID,
    "actorType" TEXT NOT NULL,
    "reason" TEXT,
    "metadata" JSONB,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobStatusEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobAttachment" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "uploadedById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "JobAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpenShiftClaim" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "status" "ShiftClaimStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OpenShiftClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TravelTimeCache" (
    "originKey" TEXT NOT NULL,
    "destKey" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "fetchedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TravelTimeCache_pkey" PRIMARY KEY ("originKey","destKey")
);

-- CreateIndex
CREATE INDEX "JobStatusEvent_jobId_at_idx" ON "JobStatusEvent"("jobId", "at");

-- CreateIndex
CREATE INDEX "JobAttachment_jobId_idx" ON "JobAttachment"("jobId");

-- CreateIndex
CREATE INDEX "OpenShiftClaim_status_idx" ON "OpenShiftClaim"("status");

-- CreateIndex
CREATE UNIQUE INDEX "OpenShiftClaim_jobId_staffId_key" ON "OpenShiftClaim"("jobId", "staffId");

-- AddForeignKey
ALTER TABLE "JobStatusEvent" ADD CONSTRAINT "JobStatusEvent_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobAttachment" ADD CONSTRAINT "JobAttachment_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenShiftClaim" ADD CONSTRAINT "OpenShiftClaim_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenShiftClaim" ADD CONSTRAINT "OpenShiftClaim_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

