# Tenant text messages: decision and state (13 December 2026)

**Built locally, disabled by default, never sent.** No provider account, sender, number or message exists. Email stays the
default for every tenant.

## Decision: one-way SMS through Twilio, alphanumeric sender "BSCJ" (WhatsApp deferred)

Sources read on 13 December 2026 (official pages, dates as stated on them): Twilio UK SMS pricing
(twilio.com/en-us/sms/pricing/gb, "current as of November 2026"); Meta WhatsApp pricing
(developers.facebook.com/docs/whatsapp/pricing); Twilio WhatsApp pricing (twilio.com/en-us/whatsapp/twilio-pricing, September
2026); Twilio WhatsApp key concepts; Twilio webhook security (usage/security, worked signature example); Twilio Message resource.

| | SMS, alphanumeric sender | WhatsApp (Twilio sender) |
| --- | --- | --- |
| Setup before a first message | Twilio account; a sender ID (listed as free, "150 locales"). **UK sender-ID registration rules: not stated on the page. Verify in the console before approval.** | Meta Business Portfolio and Business Verification; a WhatsApp sender registered through Twilio self sign-up; templates for every business-initiated message, each approved by Meta. Verification and approval durations are not stated by the official pages I read. |
| Number | None needed for one-way. | Twilio advises a *new* number for each two-way use case. Whether the existing BSCJ WhatsApp number can be registered, and what happens to the app on it, **is not stated**: the Meta pages say the standard path removes app access and a "coexistence" path exists through some providers. Not assumed; not attempted. |
| UK cost | $0.056 per segment outbound (a USD figure; GBP not stated); $0.001 fee on a failed message; alphanumeric lease free; no monthly fee for a sender ID stated. A message of up to 160 plain characters is one segment, longer ones about 153 per segment. | Twilio $0.005 per message in or out, plus Meta's per-message fee by category and country. **The UK utility rate is published only as a downloadable rate card and was not readable.** From 1 October 2026 Meta bills utility templates inside the 24-hour window and service messages beyond 1,000 free per month per number. |
| Tenant permission | Recorded per tenant by the agency, with the time and who (new). | Opt-in is also required; same record would apply. |
| Delivery tracking | Status callbacks: queued, sent, delivered, undelivered, failed (verified by signature). | Same, plus `read` where receipts are on. |
| Replies | **Impossible with an alphanumeric sender.** Every message says "Replies are not read. Call or WhatsApp 07494 949648." | Possible, so a monitored route and an owner for the inbox would be required before launch. |
| Effort and risk | Built. Approval risk is small. | Needs Meta verification, templates, a number decision and an inbound handling route: the slower path. |

**SMS is chosen because it is the quickest suitable channel for scheduling messages, needs nothing from Meta, does not touch
the existing WhatsApp number, and has an honest answer to replies (none, said plainly).** WhatsApp is not abandoned: it is a
separate milestone, below.

## What is built (migration 0021, additive; every existing tenancy stays on email)

- **Choice, never both.** `tenancy.message_channel` = `email` (default), `sms` or `office` ("we contact them; send nothing").
  Set by the agency on the property page; choosing `sms` needs a UK mobile on file and the agency's confirmation that the tenant
  agreed (stored with the time; the audit trail names the choice, not the number). Another channel clears the permission.
  Changing the mobile also clears it, so a permission is never carried to a different number.
- **No silent fallback.** A text-choosing tenant who cannot be texted (switch off, no permission, no or invalid mobile, not
  a UK mobile) is *not* emailed instead. The message waits and then fails by name, shown to the office on the job's Messages list and on the
  reconcile page with plain-English reasons. `office` tenants get nothing automatic, also by name.
- **Events:** tenant scheduling invitation (existing secure link, expiry and revocation unchanged; the link is minted per
  send and never logged) and appointment confirmation (which also covers a *reschedule*, because a new appointment is a new
  confirmation). Both reuse the existing outbox rows, keys, leases, stale-message suppression (a confirmation for a moved
  appointment is cancelled unsent), moved-out-tenant and cancelled-job rules, retry limit (5) and office retry button.
- **Not built, and why:** *tenant cancellation notice* and *reminders*: neither exists as a tenant event today (the system
  sends no tenant reminder or cancellation email), so there is nothing to reuse. Adding either is a new event for email as well. Deferred.
- **Content:** "BSCJ Gas & Heating: …", the shortened address, the link or the time, "Replies are not read. Call or WhatsApp
  07494 949648." Never a key-safe code, access note, price or landlord. Plain ASCII, at most two segments (tested).
- **Spend and safety controls (all required, or nothing sends):** `SMS_ENABLED=1` switch; account SID and token; sender ID;
  the callback URL; `SMS_DAILY_SEND_LIMIT` (a missing or invalid limit means *none*, never "unlimited"; 0 sends nothing) counted
  from the database over a rolling 24 hours and **including messages whose outcome is unknown**; optional
  `SMS_ALLOWED_RECIPIENTS` allow-list (the test deployment sets one number). The provider's Messages API has no idempotency key, so:
  a row is marked `attempting` before the request; a timeout or 5xx is *uncertain* and stops for a person (never retried
  automatically); a crash mid-request is found on the next claim and not resent; only a clean rate-limit refusal is retried.
  A hand retry is a person's deliberate second send.
- **Callbacks:** `POST /api/webhooks/sms`. The signature (HMAC-SHA1 over the configured URL plus sorted parameters, constant-time
  compare; implemented against Twilio's published worked example) is checked before anything else, against the *configured* URL,
  not the request's host. Statuses only move forward (a duplicate or a late "sent" changes nothing, "delivered" is never
  overwritten); `delivered` sets a delivery time; `undelivered`/`failed` turn the row to failed for the office; accepted is shown as "accepted by the provider; delivery
  not yet confirmed", never as delivered. Unknown ids and statuses are acknowledged and ignored. No number or text is stored or logged from a callback.
- **Replies:** this endpoint accepts delivery statuses only. There is no inbound-message route, because a one-way sender cannot
  receive replies. Nothing is discarded silently: the message itself tells the tenant where to go.

Tests: `src/lib/sms/sms.test.ts` (numbers, config, signature, ordering, classification, wording) and
`test/integration/tenant-sms.test.ts` (24 cases on a real database: selection, preferences, invalid numbers, no fallback, switch
off, allow-list, limits including unknown outcomes, timeouts, crash, retries, callbacks and their refusals, stale and
reschedule, permission withdrawal, agency isolation).

## Remaining external setup (nothing done)

1. Twilio account (the owner signs up; the token is entered by the owner only, never in chat). Confirm in the console whether a
   trial account may use an alphanumeric sender and whether UK sender-ID registration is needed (not stated on the pricing page).
2. Deployment variables (see the list above) on the Stage B project first, never the pilot until accepted.
3. The status-callback URL is the deployed `https://<host>/api/webhooks/sms`, set as `SMS_STATUS_CALLBACK_URL` exactly.
4. Real-device acceptance (the owner's phone): invitation, confirmation, delivered status, a message to a landline refused.

**Can text messaging join the initial launch?** Yes if the owner accepts a one-way channel and the Twilio steps above are
quick; otherwise launch with email and leave `SMS_ENABLED` unset, which changes nothing. It does not block launch.

## Future, separate milestone (documented only): WhatsApp triage

Tenant-to-property relationship without exposing other records; collect issue and photos; a structured case in the agency
dashboard with a reference, assignment, status and human handover; complaints kept apart from repairs; a reviewed urgent-escalation
policy. It must never certify safety, dismiss a complaint, promise attendance or imply 24/7 human monitoring. Needs a dedicated
number decision, Meta verification, templates and a monitored inbox before any build.
