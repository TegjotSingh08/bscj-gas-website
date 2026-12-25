-- Reverses 0022.
--
-- **What is lost:** which website calendar entry each added job came from, which entries were marked as tests, which
-- invoice line charged which further work, and when further work was marked as done. No job, invoice, line, further
-- work item or stored PDF is deleted.
--
-- Do not run this once an invoice charges further work: the previous build cannot see that it was charged, and an
-- added website booking could be moved again without its website calendar entry changing.
DROP TABLE IF EXISTS "invoice_remedial";
ALTER TABLE "invoice_line" DROP COLUMN IF EXISTS "remedial_id";
ALTER TABLE "remedial" DROP COLUMN IF EXISTS "completed_by";
ALTER TABLE "remedial" DROP COLUMN IF EXISTS "completed_at";
DROP TABLE IF EXISTS "website_booking_mark";
DROP TABLE IF EXISTS "website_booking_source";
