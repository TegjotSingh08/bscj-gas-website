/*
  Sending a submitted certificate record back for correction.

  Purely additive: three nullable columns on `document`, one foreign key and one
  check. No existing column changes, no default is written, and no row is read
  or rewritten — every existing document reads as "not returned", which is what
  it is.

  The check keeps the three facts together: a return carries its time and a
  non-blank reason, or none of the three is set. `returned_by` is nullable
  because `ON DELETE SET NULL` can clear it when a user is deleted, and the
  check must not turn that into a failed delete.

  There is no new table. A document is returned at most once and every fact is
  about that one row; whether a return is still *open* is derived from the
  rows (a returned document with no later certificate document for the job),
  not stored a second time.
*/
ALTER TABLE "document" ADD COLUMN "returned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "document" ADD COLUMN "returned_by" uuid;--> statement-breakpoint
ALTER TABLE "document" ADD COLUMN "return_reason" text;--> statement-breakpoint
ALTER TABLE "document" ADD CONSTRAINT "document_returned_by_app_user_id_fk" FOREIGN KEY ("returned_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document" ADD CONSTRAINT "document_return_complete" CHECK (("document"."returned_at" is null and "document"."returned_by" is null and "document"."return_reason" is null)
        or ("document"."returned_at" is not null and "document"."return_reason" is not null and length(btrim("document"."return_reason")) > 0));