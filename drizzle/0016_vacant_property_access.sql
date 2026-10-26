/*
  Access without a tenant: vacant properties, keys, key safes.

  Additive. A property's occupancy (`occupied | vacant | unconfirmed`) is declared
  by the agency and defaults to `unconfirmed` for every existing row, so nothing
  is inferred from a missing tenancy. How BSCJ gets in is a separate fact, kept
  per job in `job_access` (one row per job; the key-safe location and code are
  stored only as application-encrypted ciphertext). A new lifecycle value,
  `awaiting_scheduling`, means "access arranged, appointment not yet fixed".

  No existing row is read or rewritten. `ALTER TYPE ... ADD VALUE` is run
  before anything uses the new value, and no statement here uses it.
*/
CREATE TYPE "public"."access_method" AS ENUM('arrange_with_person', 'collect_keys', 'key_safe', 'keys_held_by_bscj');--> statement-breakpoint
CREATE TYPE "public"."occupancy_status" AS ENUM('occupied', 'vacant', 'unconfirmed');--> statement-breakpoint
ALTER TYPE "public"."job_lifecycle_status" ADD VALUE 'awaiting_scheduling' BEFORE 'scheduled';--> statement-breakpoint
CREATE TABLE "job_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"agent_organisation_id" uuid,
	"occupancy" "occupancy_status" NOT NULL,
	"method" "access_method" NOT NULL,
	"occupier_entry_confirmed" boolean DEFAULT false NOT NULL,
	"contact_name" text,
	"contact_phone" text,
	"collection_address" text,
	"key_reference" text,
	"collection_hours" text,
	"collection_window_start" timestamp with time zone,
	"collection_window_end" timestamp with time zone,
	"collection_state" text,
	"collection_confirmed_at" timestamp with time zone,
	"collection_confirmed_by" uuid,
	"collection_note" text,
	"return_instructions" text,
	"access_hours" text,
	"secret_ciphertext" text,
	"keys_collected_at" timestamp with time zone,
	"keys_collected_by" uuid,
	"keys_returned_at" timestamp with time zone,
	"keys_returned_by" uuid,
	"notes" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_access_collection_state_valid" CHECK ("job_access"."collection_state" is null or "job_access"."collection_state" in ('requested', 'confirmed')),
	CONSTRAINT "job_access_key_safe_has_secret" CHECK ("job_access"."method" <> 'key_safe' or "job_access"."secret_ciphertext" is not null),
	CONSTRAINT "job_access_window_ordered" CHECK ("job_access"."collection_window_start" is null or "job_access"."collection_window_end" is null or "job_access"."collection_window_end" > "job_access"."collection_window_start")
);
--> statement-breakpoint
ALTER TABLE "property" ADD COLUMN "occupancy_status" "occupancy_status" DEFAULT 'unconfirmed' NOT NULL;--> statement-breakpoint
ALTER TABLE "property" ADD COLUMN "occupancy_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "property" ADD COLUMN "occupancy_confirmed_by" uuid;--> statement-breakpoint
ALTER TABLE "job_access" ADD CONSTRAINT "job_access_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_access" ADD CONSTRAINT "job_access_agent_organisation_id_agent_organisation_id_fk" FOREIGN KEY ("agent_organisation_id") REFERENCES "public"."agent_organisation"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_access" ADD CONSTRAINT "job_access_collection_confirmed_by_app_user_id_fk" FOREIGN KEY ("collection_confirmed_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_access" ADD CONSTRAINT "job_access_keys_collected_by_app_user_id_fk" FOREIGN KEY ("keys_collected_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_access" ADD CONSTRAINT "job_access_keys_returned_by_app_user_id_fk" FOREIGN KEY ("keys_returned_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_access" ADD CONSTRAINT "job_access_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_access" ADD CONSTRAINT "job_access_updated_by_app_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "job_access_job_key" ON "job_access" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "job_access_organisation_idx" ON "job_access" USING btree ("agent_organisation_id");--> statement-breakpoint
ALTER TABLE "property" ADD CONSTRAINT "property_occupancy_confirmed_by_app_user_id_fk" FOREIGN KEY ("occupancy_confirmed_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;