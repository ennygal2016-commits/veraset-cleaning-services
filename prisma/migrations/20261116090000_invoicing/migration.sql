-- CreateEnum
CREATE TYPE "InvoiceLineKind" AS ENUM ('SERVICE', 'ADDON', 'FEE', 'LATE_FEE', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "IntegrationProvider" AS ENUM ('QUICKBOOKS');

-- CreateEnum
CREATE TYPE "IntegrationStatus" AS ENUM ('CONNECTED', 'NEEDS_REAUTH', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "SyncStatus" AS ENUM ('PENDING', 'SYNCED', 'FAILED', 'SKIPPED');

-- AlterEnum
ALTER TYPE "PaymentStatus" ADD VALUE 'REQUIRES_ACTION';

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "chargeAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "creditedCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastChargeAt" TIMESTAMPTZ(3),
ADD COLUMN     "lastChargeError" TEXT;

-- AlterTable
ALTER TABLE "InvoiceLine" ADD COLUMN     "kind" "InvoiceLineKind" NOT NULL DEFAULT 'SERVICE',
ADD COLUMN     "serviceId" UUID;

-- CreateTable
CREATE TABLE "NumberSequence" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "NumberSequence_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "IntegrationConnection" (
    "id" UUID NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "status" "IntegrationStatus" NOT NULL DEFAULT 'CONNECTED',
    "realmId" TEXT NOT NULL,
    "companyName" TEXT,
    "environment" TEXT NOT NULL DEFAULT 'sandbox',
    "accessTokenEnc" TEXT NOT NULL,
    "refreshTokenEnc" TEXT NOT NULL,
    "accessExpiresAt" TIMESTAMPTZ(3) NOT NULL,
    "refreshExpiresAt" TIMESTAMPTZ(3),
    "mapping" JSONB NOT NULL DEFAULT '{}',
    "connectedById" UUID,
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "IntegrationConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncRecord" (
    "id" UUID NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" UUID NOT NULL,
    "status" "SyncStatus" NOT NULL DEFAULT 'PENDING',
    "externalId" TEXT,
    "syncToken" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextAttemptAt" TIMESTAMPTZ(3),
    "syncedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SyncRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationConnection_provider_key" ON "IntegrationConnection"("provider");

-- CreateIndex
CREATE INDEX "SyncRecord_status_nextAttemptAt_idx" ON "SyncRecord"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "SyncRecord_provider_entity_entityId_key" ON "SyncRecord"("provider", "entity", "entityId");

