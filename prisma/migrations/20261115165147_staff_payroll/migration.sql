-- CreateEnum
CREATE TYPE "StaffChecklistKind" AS ENUM ('ONBOARDING', 'OFFBOARDING');

-- CreateEnum
CREATE TYPE "StaffNoteKind" AS ENUM ('NOTE', 'WARNING', 'COMMENDATION');

-- CreateEnum
CREATE TYPE "PayAdjustmentKind" AS ENUM ('BONUS', 'REIMBURSEMENT', 'DEDUCTION');

-- AlterEnum
ALTER TYPE "PayPeriodStatus" ADD VALUE 'APPROVED';

-- AlterTable
ALTER TABLE "PayPeriod" ADD COLUMN     "approvedAt" TIMESTAMPTZ(3),
ADD COLUMN     "approvedById" UUID;

-- AlterTable
ALTER TABLE "Staff" ADD COLUMN     "uniformSizes" JSONB;

-- AlterTable
ALTER TABLE "StaffDocument" ADD COLUMN     "reminded30At" TIMESTAMPTZ(3),
ADD COLUMN     "reminded7At" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "TimeEntry" ADD COLUMN     "clockOutDistanceM" INTEGER,
ADD COLUMN     "editBreakMinutes" INTEGER,
ADD COLUMN     "editClockInAt" TIMESTAMPTZ(3),
ADD COLUMN     "editClockOutAt" TIMESTAMPTZ(3),
ADD COLUMN     "editReason" TEXT,
ADD COLUMN     "editRequestedAt" TIMESTAMPTZ(3),
ADD COLUMN     "editRequestedById" UUID,
ADD COLUMN     "manuallyEdited" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "StaffChecklistItem" (
    "id" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "list" "StaffChecklistKind" NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "doneAt" TIMESTAMPTZ(3),
    "doneById" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffNote" (
    "id" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "kind" "StaffNoteKind" NOT NULL,
    "body" TEXT NOT NULL,
    "authorId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "StaffNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayAdjustment" (
    "id" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "payPeriodId" UUID NOT NULL,
    "kind" "PayAdjustmentKind" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "note" TEXT NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffChecklistItem_staffId_list_key_key" ON "StaffChecklistItem"("staffId", "list", "key");

-- CreateIndex
CREATE INDEX "StaffNote_staffId_createdAt_idx" ON "StaffNote"("staffId", "createdAt");

-- CreateIndex
CREATE INDEX "PayAdjustment_payPeriodId_idx" ON "PayAdjustment"("payPeriodId");

-- AddForeignKey
ALTER TABLE "StaffChecklistItem" ADD CONSTRAINT "StaffChecklistItem_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffNote" ADD CONSTRAINT "StaffNote_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayAdjustment" ADD CONSTRAINT "PayAdjustment_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayAdjustment" ADD CONSTRAINT "PayAdjustment_payPeriodId_fkey" FOREIGN KEY ("payPeriodId") REFERENCES "PayPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

