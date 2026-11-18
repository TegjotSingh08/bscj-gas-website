/*
  Who is invoiced, per agency.

  Additive. One column on `agent_organisation`, defaulting to 'landlord' (the payer every
  existing agency already has), so no existing agency, job or invoice changes. The office
  can set an agency to 'agency'; that decides the payer of NEW jobs only.
*/
ALTER TABLE "agent_organisation" ADD COLUMN "invoice_payer" text DEFAULT 'landlord' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_organisation" ADD CONSTRAINT "agent_organisation_invoice_payer_valid" CHECK ("agent_organisation"."invoice_payer" in ('landlord', 'agency'));