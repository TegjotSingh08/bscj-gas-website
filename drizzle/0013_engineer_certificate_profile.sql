/*
  The certificate details BSCJ holds for one engineer.

  Purely additive: one new table, its own indexes and its own foreign keys.
  No existing table is altered, no column changes type or nullability, and no
  row is read or rewritten. `app_user` is untouched — this holds detail about
  an account, not a second idea of who somebody is.

  Every value is `text`, including the ones written with digits. A telephone
  number, a Gas Safe registration and an ID card number are identifiers: given
  a numeric type, `07512851193` loses its leading zero and becomes a wrong
  number on a legal document.

  `gas_safe_number` is the business's registration. `id_card_number` is the
  individual engineer's licence card. Two identifiers, two lines on the
  certificate, two columns.

  Before this, the Company / Installer block was filled from the **global**
  business identity and `app_user.name`, which is correct for exactly one
  engineer under exactly one trading name and quietly wrong for anybody else.

  Journal timestamp `1790900000000`, strictly after `0012`'s `1790800000000`
  — see `drizzle/README.md`. The migrator applies an entry only when that
  number is greater than the newest already applied, so this is the thing that
  decides whether the SQL runs at all.
*/
CREATE TABLE "engineer_certificate_profile" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"print_name" text,
	"company_name" text,
	"address_lines" jsonb,
	"postcode" text,
	"phone" text,
	"gas_safe_number" text,
	"id_card_number" text,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "engineer_certificate_profile" ADD CONSTRAINT "engineer_certificate_profile_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engineer_certificate_profile" ADD CONSTRAINT "engineer_certificate_profile_updated_by_app_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "engineer_certificate_profile_user_key" ON "engineer_certificate_profile" USING btree ("user_id");