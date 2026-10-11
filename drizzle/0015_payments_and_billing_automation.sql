/*
  Payment collection and automatic invoicing.

  Purely additive: five new tables and one nullable column on `invoice`. No
  existing column changes, no default is written to an existing row, and no row
  is read or rewritten. Every existing invoice reads `paid_via` as null, which is
  what an unpaid invoice has and is harmless on a paid one.

  - `payment_attempt`  one attempt to collect an invoice through the provider's
                       hosted checkout. A partial unique index allows one live
                       attempt per invoice.
  - `payment`          a customer payment the provider confirmed (not a payout).
  - `provider_event`   every provider event, stored before it is acted on and
                       deduplicated by the provider's event id.
  - `billing_hold`     a reason not to invoice, collect or chase.
  - `billing_attention` something about billing that needs a person.

  Depends on 0014 only by ordering (journal `when`); it touches no 0014 object.
*/
CREATE TABLE "billing_attention" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid,
	"invoice_id" uuid,
	"code" text NOT NULL,
	"detail" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "billing_hold" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"source" text NOT NULL,
	"reason" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_at" timestamp with time zone,
	"released_by" uuid
);
--> statement-breakpoint
CREATE TABLE "payment_attempt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"provider" text DEFAULT 'stripe' NOT NULL,
	"mode" text NOT NULL,
	"status" text NOT NULL,
	"amount_pence" integer NOT NULL,
	"currency" text NOT NULL,
	"checkout_session_id" text,
	"payment_intent_id" text,
	"checkout_url" text,
	"expires_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"attempt_id" uuid,
	"provider" text DEFAULT 'stripe' NOT NULL,
	"mode" text NOT NULL,
	"payment_intent_id" text NOT NULL,
	"charge_id" text,
	"amount_pence" integer NOT NULL,
	"currency" text NOT NULL,
	"applies_to_invoice" boolean DEFAULT true NOT NULL,
	"duplicate_reason" text,
	"refunded_pence" integer DEFAULT 0 NOT NULL,
	"dispute_state" text,
	"disputed_pence" integer DEFAULT 0 NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"source_event_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"event_id" text NOT NULL,
	"type" text NOT NULL,
	"livemode" boolean NOT NULL,
	"object_id" text,
	"payload" jsonb NOT NULL,
	"state" text DEFAULT 'received' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "invoice" ADD COLUMN "paid_via" text;--> statement-breakpoint
ALTER TABLE "billing_attention" ADD CONSTRAINT "billing_attention_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_attention" ADD CONSTRAINT "billing_attention_invoice_id_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoice"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_hold" ADD CONSTRAINT "billing_hold_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_hold" ADD CONSTRAINT "billing_hold_released_by_app_user_id_fk" FOREIGN KEY ("released_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_attempt" ADD CONSTRAINT "payment_attempt_invoice_id_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoice"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_invoice_id_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoice"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_attempt_id_payment_attempt_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."payment_attempt"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "billing_attention_state_idx" ON "billing_attention" USING btree ("state");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_attention_one_open" ON "billing_attention" USING btree ("dedupe_key") WHERE "billing_attention"."state" = 'open';--> statement-breakpoint
CREATE INDEX "billing_hold_subject_idx" ON "billing_hold" USING btree ("subject_type","subject_id");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_hold_one_active" ON "billing_hold" USING btree ("subject_type","subject_id","source") WHERE "billing_hold"."released_at" is null;--> statement-breakpoint
CREATE INDEX "payment_attempt_invoice_idx" ON "payment_attempt" USING btree ("invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_attempt_session_key" ON "payment_attempt" USING btree ("checkout_session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_attempt_one_live_per_invoice" ON "payment_attempt" USING btree ("invoice_id") WHERE "payment_attempt"."status" in ('creating', 'open');--> statement-breakpoint
CREATE UNIQUE INDEX "payment_intent_key" ON "payment" USING btree ("provider","payment_intent_id");--> statement-breakpoint
CREATE INDEX "payment_invoice_idx" ON "payment" USING btree ("invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "provider_event_key" ON "provider_event" USING btree ("provider","event_id");--> statement-breakpoint
CREATE INDEX "provider_event_state_idx" ON "provider_event" USING btree ("state");