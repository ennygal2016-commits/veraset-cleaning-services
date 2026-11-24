-- CreateIndex
CREATE INDEX "Job_pendingWindowStart_idx" ON "Job"("pendingWindowStart");

-- CreateIndex
CREATE INDEX "JobPhoto_createdAt_idx" ON "JobPhoto"("createdAt");

-- CreateIndex
CREATE INDEX "Notification_createdAt_idx" ON "Notification"("createdAt");

-- CreateIndex
CREATE INDEX "Session_expires_idx" ON "Session"("expires");

-- CreateIndex
CREATE INDEX "Ticket_status_lastMessageAt_idx" ON "Ticket"("status", "lastMessageAt");

-- CreateIndex
CREATE INDEX "WebhookDelivery_createdAt_idx" ON "WebhookDelivery"("createdAt");

