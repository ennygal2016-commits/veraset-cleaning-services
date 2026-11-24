-- CreateEnum
CREATE TYPE "SupplyRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'DENIED', 'ISSUED', 'CANCELLED');

-- AlterTable
ALTER TABLE "InventoryItem" ADD COLUMN     "sdsKey" TEXT,
ADD COLUMN     "sdsName" TEXT;

-- AlterTable
ALTER TABLE "KeyMovement" ADD COLUMN     "jobId" UUID,
ADD COLUMN     "signatureKey" TEXT,
ADD COLUMN     "signedName" TEXT;

-- AlterTable
ALTER TABLE "KeyRecord" ADD COLUMN     "checkedOutAt" TIMESTAMPTZ(3),
ADD COLUMN     "overdueAlertedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "StockLocation" ADD COLUMN     "teamId" UUID;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "supplyRequestId" UUID,
ADD COLUMN     "transferId" UUID;

-- CreateTable
CREATE TABLE "SupplyRequest" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "staffId" UUID NOT NULL,
    "status" "SupplyRequestStatus" NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "decidedById" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "decisionNote" TEXT,
    "fromLocationId" UUID,
    "toLocationId" UUID,
    "issuedAt" TIMESTAMPTZ(3),
    "issuedById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SupplyRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyRequestLine" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "approvedQuantity" INTEGER,

    CONSTRAINT "SupplyRequestLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceSupplyEstimate" (
    "serviceId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "milliUnits" INTEGER NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ServiceSupplyEstimate_pkey" PRIMARY KEY ("serviceId","itemId")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupplyRequest_number_key" ON "SupplyRequest"("number");

-- CreateIndex
CREATE INDEX "SupplyRequest_status_createdAt_idx" ON "SupplyRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SupplyRequest_staffId_createdAt_idx" ON "SupplyRequest"("staffId", "createdAt");

-- CreateIndex
CREATE INDEX "SupplyRequestLine_requestId_idx" ON "SupplyRequestLine"("requestId");

-- AddForeignKey
ALTER TABLE "SupplyRequest" ADD CONSTRAINT "SupplyRequest_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyRequestLine" ADD CONSTRAINT "SupplyRequestLine_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "SupplyRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyRequestLine" ADD CONSTRAINT "SupplyRequestLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceSupplyEstimate" ADD CONSTRAINT "ServiceSupplyEstimate_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "InventoryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

