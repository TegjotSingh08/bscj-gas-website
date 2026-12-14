/*
  Tenant mobile messaging (disabled by default in the application).

  Additive: columns only, no new table, no backfill. Every existing tenancy keeps message_channel = 'email', so nothing
  changes for anyone until an agency or the office chooses text messages for a tenant AND the SMS switch is on.
  outbound_email gains the transport (channel) and the provider's delivery status for a mobile message.
*/
--> statement-breakpoint
ALTER TABLE "outbound_email" ADD COLUMN "channel" text DEFAULT 'email' NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_email" ADD COLUMN "provider_message_id" text;--> statement-breakpoint
ALTER TABLE "outbound_email" ADD COLUMN "delivery_status" text;--> statement-breakpoint
ALTER TABLE "outbound_email" ADD COLUMN "delivered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outbound_email" ADD COLUMN "delivery_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tenancy" ADD COLUMN "message_channel" text DEFAULT 'email' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenancy" ADD COLUMN "sms_permission_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_email_provider_message_id" ON "outbound_email" USING btree ("provider_message_id");--> statement-breakpoint
ALTER TABLE "tenancy" ADD CONSTRAINT "tenancy_message_channel_valid" CHECK ("tenancy"."message_channel" in ('email','sms','office'));