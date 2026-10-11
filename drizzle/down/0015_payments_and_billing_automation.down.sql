-- Reverses 0015.
--
-- Drops the five payment and billing tables and `invoice.paid_via`.
--
-- **What is lost.** Every payment attempt, every recorded customer payment,
-- every stored provider event, every billing hold and attention row, and which
-- paid invoices were paid by the provider rather than by hand. **That is the
-- only record here of a card payment**: an invoice marked paid by a verified
-- provider event stays `paid`, but the payment reference, refunds and disputes
-- disappear with the table. Take an export first (see below). The money itself
-- is in the provider's dashboard and is unaffected.
--
-- **What is not lost.** Invoices, their numbers, lines, PDFs and statuses; every
-- certificate; every job. Nothing reaches back into an issued invoice.
--
-- **Code during a rollback.** The running build names these tables, so roll the
-- application back first or together. An older build never looks at them.
--
-- Before running it, see what would be discarded:
--
--   SELECT count(*) FROM payment;  SELECT count(*) FROM payment_attempt;
--   SELECT count(*) FROM provider_event;  SELECT count(*) FROM billing_hold;
--   SELECT count(*) FROM billing_attention;
--   SELECT id, invoice_id, payment_intent_id, amount_pence, refunded_pence, dispute_state FROM payment;

DROP TABLE IF EXISTS "billing_attention";
DROP TABLE IF EXISTS "billing_hold";
DROP TABLE IF EXISTS "provider_event";
DROP TABLE IF EXISTS "payment";
DROP TABLE IF EXISTS "payment_attempt";
ALTER TABLE "invoice" DROP COLUMN IF EXISTS "paid_via";
