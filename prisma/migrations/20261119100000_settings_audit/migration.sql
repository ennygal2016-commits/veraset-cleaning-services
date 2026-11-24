-- AlterTable
ALTER TABLE "User" ADD COLUMN     "mfaRequired" BOOLEAN NOT NULL DEFAULT false;


-- Audit rows are append-only (Phase 20). UPDATE is refused except the FK's own ON DELETE SET NULL
-- when a user is hard-deleted (history stays, the actor link goes). DELETE is refused unless the
-- transaction opts in with set_config('brightnest.audit_purge', 'on', true) (test clean-up,
-- retention jobs). TRUNCATE (pnpm db:seed) is a table-level operation and is not affected.
CREATE OR REPLACE FUNCTION audit_log_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."actorId" IS NULL AND (to_jsonb(NEW) - 'actorId') = (to_jsonb(OLD) - 'actorId') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'AuditLog is append-only: rows cannot be changed' USING ERRCODE = '42501';
  END IF;
  IF current_setting('brightnest.audit_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'AuditLog is append-only: rows cannot be deleted' USING ERRCODE = '42501';
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_append_only
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();
