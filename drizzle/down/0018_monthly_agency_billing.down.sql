-- Reverses 0018.
--
-- Drops the job claims, the invoice revision counter and the agency billing cycle. **What is lost:** which agencies
-- were on monthly billing (all read as per-job again under the previous build) and the database guard against a job
-- being on two live invoices where one of them is monthly. No invoice, line, number or stored PDF is deleted.
--
-- Do not run this once a monthly invoice exists unless the monthly invoices are understood: the previous build
-- cannot see which jobs they charged and would offer those jobs for invoicing again.
DROP TABLE IF EXISTS "invoice_job";
DROP INDEX IF EXISTS "invoice_monthly_draft_key";
ALTER TABLE "invoice" DROP CONSTRAINT IF EXISTS "invoice_monthly_shape";
ALTER TABLE "invoice" DROP COLUMN IF EXISTS "revision";
ALTER TABLE "agent_organisation" DROP CONSTRAINT IF EXISTS "agent_organisation_billing_cycle_valid";
ALTER TABLE "agent_organisation" DROP COLUMN IF EXISTS "billing_cycle";
