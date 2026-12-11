-- Reverses 0020.
--
-- Drops the per-source import links and `portfolio_import.source`. **What is lost:** each agency's remembered property
-- references and last-imported values; the next upload then treats every held property as unlinked and matches by
-- address as it did before. No property, tenancy or compliance record is touched.
DROP TABLE IF EXISTS "property_import_link";
ALTER TABLE "portfolio_import" DROP COLUMN IF EXISTS "source";
