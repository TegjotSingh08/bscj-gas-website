/*
  Repeat portfolio updates.

  Additive: one new table and one nullable column. `property_import_link` remembers, per agency and import source,
  the agency's own property reference and what the export last said, so a later upload can show what changed and an
  old export cannot overwrite a newer correction. Nothing is backfilled; with no rows the importer behaves as before.
*/
--> statement-breakpoint
CREATE TABLE "property_import_link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_organisation_id" uuid NOT NULL,
	"source" text NOT NULL,
	"property_id" uuid NOT NULL,
	"external_ref" text,
	"last_values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_import_id" uuid,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "portfolio_import" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "property_import_link" ADD CONSTRAINT "property_import_link_agent_organisation_id_agent_organisation_id_fk" FOREIGN KEY ("agent_organisation_id") REFERENCES "public"."agent_organisation"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_import_link" ADD CONSTRAINT "property_import_link_property_id_property_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."property"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_import_link" ADD CONSTRAINT "property_import_link_last_import_id_portfolio_import_id_fk" FOREIGN KEY ("last_import_id") REFERENCES "public"."portfolio_import"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "property_import_link_property_key" ON "property_import_link" USING btree ("agent_organisation_id","source","property_id");--> statement-breakpoint
CREATE UNIQUE INDEX "property_import_link_ref_key" ON "property_import_link" USING btree ("agent_organisation_id","source","external_ref") WHERE "property_import_link"."external_ref" is not null;--> statement-breakpoint
CREATE INDEX "property_import_link_property_idx" ON "property_import_link" USING btree ("property_id");