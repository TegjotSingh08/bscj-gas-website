-- Reverses 0019.
--
-- Drops `job.invoice_address_correction`. **What is lost:** the corrected service addresses and why they were set.
-- Issued invoices are unaffected (each froze its own address). An unissued draft would print the uncorrected
-- address again, so check open drafts before reversing.
ALTER TABLE "job" DROP COLUMN IF EXISTS "invoice_address_correction";
