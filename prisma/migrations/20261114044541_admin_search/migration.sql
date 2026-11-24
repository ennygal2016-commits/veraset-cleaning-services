-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- CreateIndex
CREATE INDEX "Client_displayName_trgm_idx" ON "Client" USING GIN ("displayName" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Client_email_trgm_idx" ON "Client" USING GIN ("email" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Lead_lastName_trgm_idx" ON "Lead" USING GIN ("lastName" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Lead_companyName_trgm_idx" ON "Lead" USING GIN ("companyName" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Staff_lastName_trgm_idx" ON "Staff" USING GIN ("lastName" gin_trgm_ops);

