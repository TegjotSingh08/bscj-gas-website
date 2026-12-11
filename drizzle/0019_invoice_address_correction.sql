/*
  Correcting the address an invoice prints.

  Additive. One nullable column on `job`. Nothing is backfilled: every existing job reads as having no correction,
  and no issued invoice reads the column.
*/
--> statement-breakpoint
ALTER TABLE "job" ADD COLUMN "invoice_address_correction" jsonb;
