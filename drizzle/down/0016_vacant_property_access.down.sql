-- Reverses 0016.
--
-- Drops `job_access`, the three `property.occupancy_*` columns and the two new
-- enum types.
--
-- **What is lost.** Every recorded access arrangement: methods, contacts, key
-- references, collection windows and states, the keys collected/returned
-- timestamps, and the encrypted key-safe details. Which properties an agency had
-- declared vacant or occupied. Invoices, certificates, jobs and tenancies are
-- untouched.
--
-- **What is NOT reversed.** PostgreSQL cannot drop a value from an enum, so
-- `job_lifecycle_status` keeps `awaiting_scheduling`. It is harmless while no job
-- uses it. If any job is *in* that status, move it first (to `scheduled`,
-- `awaiting_tenant` or `cancelled`) through the application; the older build
-- does not know the status and would not list the job sensibly.
--
-- **Code during a rollback.** The running build names these objects, so roll the
-- application back first or together. An older build never looks at them.
--
-- Before running it, see what would be discarded:
--
--   SELECT count(*) FROM job_access;
--   SELECT occupancy_status, count(*) FROM property GROUP BY 1;
--   SELECT count(*) FROM job WHERE lifecycle_status = 'awaiting_scheduling';

DROP TABLE IF EXISTS "job_access";
ALTER TABLE "property" DROP CONSTRAINT IF EXISTS "property_occupancy_confirmed_by_app_user_id_fk";
ALTER TABLE "property" DROP COLUMN IF EXISTS "occupancy_confirmed_by";
ALTER TABLE "property" DROP COLUMN IF EXISTS "occupancy_confirmed_at";
ALTER TABLE "property" DROP COLUMN IF EXISTS "occupancy_status";
DROP TYPE IF EXISTS "public"."access_method";
DROP TYPE IF EXISTS "public"."occupancy_status";
