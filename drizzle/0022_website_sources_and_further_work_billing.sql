/*
  Website booking sources, test marks, and billing approved further work.

  Additive: three new tables and three nullable columns. No existing row is changed.

  A job already added from the website's calendar is given its source row here. It is recognised only by the
  "website_calendar" note its own creation left on the timeline, never by price, date or reference. If its
  appointment has been changed since, its calendar id may no longer be the website's, so the id is left empty
  and the office treats the source as unknown.
*/
--> statement-breakpoint
CREATE TABLE "invoice_remedial" (
	"remedial_id" uuid PRIMARY KEY NOT NULL,
	"invoice_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "website_booking_mark" (
	"calendar_event_id" text PRIMARY KEY NOT NULL,
	"reason" text NOT NULL,
	"marked_by" uuid,
	"marked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"restored_by" uuid,
	"restored_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "website_booking_source" (
	"job_id" uuid PRIMARY KEY NOT NULL,
	"calendar_event_id" text,
	"calendar_key" text,
	"entry_version" text,
	"entry_start" timestamp with time zone,
	"entry_end" timestamp with time zone,
	"entry_cancelled" boolean DEFAULT false NOT NULL,
	"checked_at" timestamp with time zone,
	"added_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invoice_line" ADD COLUMN "remedial_id" uuid;--> statement-breakpoint
ALTER TABLE "remedial" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "remedial" ADD COLUMN "completed_by" uuid;--> statement-breakpoint
ALTER TABLE "invoice_remedial" ADD CONSTRAINT "invoice_remedial_remedial_id_remedial_id_fk" FOREIGN KEY ("remedial_id") REFERENCES "public"."remedial"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_remedial" ADD CONSTRAINT "invoice_remedial_invoice_id_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoice"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_booking_mark" ADD CONSTRAINT "website_booking_mark_marked_by_app_user_id_fk" FOREIGN KEY ("marked_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_booking_mark" ADD CONSTRAINT "website_booking_mark_restored_by_app_user_id_fk" FOREIGN KEY ("restored_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_booking_source" ADD CONSTRAINT "website_booking_source_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_booking_source" ADD CONSTRAINT "website_booking_source_added_by_app_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_remedial_invoice_idx" ON "invoice_remedial" USING btree ("invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "website_booking_source_event_key" ON "website_booking_source" USING btree ("calendar_event_id");--> statement-breakpoint
ALTER TABLE "invoice_line" ADD CONSTRAINT "invoice_line_remedial_id_remedial_id_fk" FOREIGN KEY ("remedial_id") REFERENCES "public"."remedial"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remedial" ADD CONSTRAINT "remedial_completed_by_app_user_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_line_remedial_idx" ON "invoice_line" USING btree ("remedial_id");--> statement-breakpoint
INSERT INTO "website_booking_source" ("job_id", "calendar_event_id")
SELECT j."id",
       CASE WHEN j."calendar_previous_event_id" IS NULL AND NOT EXISTS (
         SELECT 1 FROM "activity" m WHERE m."job_id" = j."id"
            AND m."kind" IN ('appointment.scheduled', 'appointment.rescheduled', 'appointment.cancelled')
       ) THEN j."calendar_event_id" END
  FROM "job" j
 WHERE EXISTS (
   SELECT 1 FROM "activity" a WHERE a."job_id" = j."id"
      AND a."kind" = 'job.created' AND a."detail"->>'source' = 'website_calendar'
 );
