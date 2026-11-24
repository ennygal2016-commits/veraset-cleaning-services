-- AlterEnum
ALTER TYPE "LeadStatus" ADD VALUE 'WAITLIST';

-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "bookingKey" TEXT,
ADD COLUMN     "stripeSetupIntentId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Job_bookingKey_key" ON "Job"("bookingKey");

-- CreateIndex
CREATE UNIQUE INDEX "Job_stripeSetupIntentId_key" ON "Job"("stripeSetupIntentId");

