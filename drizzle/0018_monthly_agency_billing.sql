/*
  Monthly agency billing.

  Additive. Every agency reads as `per_job`, so nothing changes until the office switches one. `invoice_job`
  records which live invoice a job is on; its primary key is what stops a job being charged twice, whether the
  other invoice is per-job or monthly. The backfill at the end reads existing invoices and writes only to the
  new table: no existing invoice, line, job or agency row is altered.
*/
--> statement-breakpoint
CREATE TABLE "invoice_job" (
	"job_id" uuid PRIMARY KEY NOT NULL,
	"invoice_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_organisation" ADD COLUMN "billing_cycle" text DEFAULT 'per_job' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoice" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoice_job" ADD CONSTRAINT "invoice_job_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_job" ADD CONSTRAINT "invoice_job_invoice_id_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoice"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_job_invoice_idx" ON "invoice_job" USING btree ("invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_monthly_draft_key" ON "invoice" USING btree ("billing_customer_id","period_start") WHERE "invoice"."status" = 'draft' and "invoice"."period_start" is not null;--> statement-breakpoint
ALTER TABLE "agent_organisation" ADD CONSTRAINT "agent_organisation_billing_cycle_valid" CHECK ("agent_organisation"."billing_cycle" in ('per_job', 'monthly'));--> statement-breakpoint
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_monthly_shape" CHECK ("invoice"."period_start" is null or ("invoice"."period_end" is not null and "invoice"."primary_job_id" is null and "invoice"."agent_organisation_id" is not null));--> statement-breakpoint
/* Jobs already on a live invoice, individually invoiced ones included. A voided invoice holds nothing. */
INSERT INTO "invoice_job" ("job_id", "invoice_id")
  SELECT "primary_job_id", "id" FROM "invoice" WHERE "primary_job_id" IS NOT NULL AND "status" <> 'void'
  ON CONFLICT ("job_id") DO NOTHING;--> statement-breakpoint
INSERT INTO "invoice_job" ("job_id", "invoice_id")
  SELECT DISTINCT ON (l."job_id") l."job_id", i."id"
    FROM "invoice_line" l JOIN "invoice" i ON i."id" = l."invoice_id"
   WHERE l."job_id" IS NOT NULL AND i."status" <> 'void'
   ORDER BY l."job_id", i."created_at"
  ON CONFLICT ("job_id") DO NOTHING;
