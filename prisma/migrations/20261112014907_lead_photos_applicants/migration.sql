-- AlterEnum
ALTER TYPE "StaffDocumentType" ADD VALUE 'RESUME';

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "ipAddress" TEXT,
ADD COLUMN     "photoKeys" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Staff" ADD COLUMN     "application" JSONB;
