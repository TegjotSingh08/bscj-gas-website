-- Reverses 0014.
--
-- Drops the three "returned for correction" columns on `document` and the check
-- and foreign key that belong to them.
--
-- **What is lost.** Which documents the office sent back, by whom, when and why.
-- Nothing else: the documents themselves, their PDFs, every released
-- certificate and the job timeline (`certificate.returned` entries) are not
-- touched.
--
-- **What changes afterwards.** A document that was returned reads as waiting
-- for review again, and can be released. An administrator should release or
-- re-return nothing until the application has been rolled back to a build that
-- does not know about returns; otherwise a record the office meant to have
-- corrected could be released from the review list. Roll the application back
-- first, or together. The other direction is safe: an older build never looks
-- at these columns.
--
-- Before running it, see what would be discarded:
--
--   SELECT d.id, d.job_id, d.returned_at, d.return_reason
--     FROM document d WHERE d.returned_at IS NOT NULL;

ALTER TABLE "document" DROP CONSTRAINT IF EXISTS "document_return_complete";
ALTER TABLE "document" DROP CONSTRAINT IF EXISTS "document_returned_by_app_user_id_fk";
ALTER TABLE "document" DROP COLUMN IF EXISTS "return_reason";
ALTER TABLE "document" DROP COLUMN IF EXISTS "returned_by";
ALTER TABLE "document" DROP COLUMN IF EXISTS "returned_at";
