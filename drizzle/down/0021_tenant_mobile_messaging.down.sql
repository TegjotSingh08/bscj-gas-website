-- Reverses 0021.
--
-- **What is lost:** each tenant's chosen channel and recorded text permission, and the delivery status of any mobile
-- message already sent. A queued mobile message would have no channel after this and would be sent as an email, so
-- the SMS switch must be off and the outbox drained or cancelled first.
ALTER TABLE "tenancy" DROP CONSTRAINT IF EXISTS "tenancy_message_channel_valid";
DROP INDEX IF EXISTS "outbound_email_provider_message_id";
ALTER TABLE "tenancy" DROP COLUMN IF EXISTS "sms_permission_at";
ALTER TABLE "tenancy" DROP COLUMN IF EXISTS "message_channel";
ALTER TABLE "outbound_email" DROP COLUMN IF EXISTS "delivery_updated_at";
ALTER TABLE "outbound_email" DROP COLUMN IF EXISTS "delivered_at";
ALTER TABLE "outbound_email" DROP COLUMN IF EXISTS "delivery_status";
ALTER TABLE "outbound_email" DROP COLUMN IF EXISTS "provider_message_id";
ALTER TABLE "outbound_email" DROP COLUMN IF EXISTS "channel";
