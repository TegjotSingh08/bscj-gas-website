-- Reverses 0017.
--
-- Drops `agent_organisation.invoice_payer` and its check. **What is lost:** which agencies were set to be
-- invoiced themselves. Jobs already booked keep the billing customer they were created with (that is a
-- column on the job, not on the organisation), so no invoice changes; new jobs would bill the landlord again.
ALTER TABLE "agent_organisation" DROP CONSTRAINT IF EXISTS "agent_organisation_invoice_payer_valid";
ALTER TABLE "agent_organisation" DROP COLUMN IF EXISTS "invoice_payer";
