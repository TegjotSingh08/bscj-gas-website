# Follow-on milestone: tenant SMS and WhatsApp notifications

**Status: PLANNED. Not implemented, not tested, not launch-ready, not approved.** Requested 29 November 2026. It is
separate from the current completion milestone and does not delay it. No provider account has been created, nothing has
been spent and no message has been sent.

## 1. Recommendation: staged, SMS first

| Stage | What | Why |
| --- | --- | --- |
| **1 (smallest useful release)** | One-way SMS alongside email: scheduling invitation, appointment confirmation, appointment moved or cancelled, one reminder the day before | Reaches any mobile with no app and no template approval; the product already holds tenant mobiles and already works for a tenant with no email |
| 2 | WhatsApp utility templates, only for tenants who opted in to WhatsApp | Needs a Meta business setup, an approved template per message, recorded opt-in and a second set of delivery rules; worth it once Stage 1 shows who prefers it |
| 3 (separate decision) | Two-way replies | A different product: somebody has to read and answer them |

## 2. How it reuses what exists

- **Same triggers.** The outbox (`outbound_email`) already queues the tenant invitation and appointment confirmation,
  stands messages down when the job changes (cancelled, moved, tenant replaced, already booked), holds appointment
  messages until the calendar write has succeeded, claims one worker per message and caps attempts. SMS rows go through
  the same rules.
- **Needs new work:** a `channel` on the queued row (or a sibling table), a phone-number recipient, an SMS transport
  beside `deliver`, short message texts, a delivery-status webhook, and **a reminder event, which does
  not exist for email either**, and a text version of the cancellation below. Migrations will be required.
- **Already built, email only (25 December 2026):** when the office cancels an appointment or a whole job it can tick
  "Email the tenant that this appointment is cancelled". It is unticked by default, so a cancellation still tells nobody
  unless the office chooses it, and it is offered only to somebody our records show was told that time (or, for a website
  booking, the customer who picked it). A tenant who chose text messages is not emailed instead: the office is shown the
  number to ring. The agency is not emailed; its job page shows the cancelled visit. A moved appointment sends the new
  confirmation, which does not mention the old time.
- **Same links.** The tenant link is already 32 random bytes, stored only as a hash, tied to one job, and refused once the
  tenant is replaced. The reference-plus-postcode page stays as the fallback.

## 3. Preferences, failures, duplicates, limits, office view

- **Preference per tenancy:** email, SMS, both, or "do not message", set by the agency or office; an opt-out is recorded
  with its date and always wins. Default for an existing tenant: **email only** until the owner decides otherwise (see
  the questions).
- **States, kept apart:** queued, accepted by the provider, delivered (from the provider's status callback, signature
  verified), undelivered or failed, uncertain. "Accepted" is never shown as "delivered".
- **Duplicates:** one row per job, event, appointment time and channel, with a unique key; the existing claim and lease.
  No reliance on provider-side de-duplication.
- **Retries:** at most 3 for a definite, temporary refusal; **none** for an uncertain outcome (it may have arrived); none
  for an invalid number or an opt-out.
- **Office fallback:** a "tenant not reached" list showing the job, the reason and the actions: ring them, correct the
  number, send by email, or book on their behalf (the office booking controls already exist). A tenant who cannot use the
  link is told to call or WhatsApp the business number.

## 4. Links and privacy

- A message carries the business name, what is being asked, one link, and the phone number. **No tenant or landlord
  name, no full address, no price, and never a key-safe code, key location or access instruction.** The message builder
  gets no access data at all, with a test that proves it.
- Links: one live link per job; revoked on booking, cancellation, tenant change or opt-out; the current lifetime is 90
  days and should be shorter for SMS (suggested 14 days, owner decision). Opening a link changes nothing; booking needs a
  deliberate press, so a link scanner cannot book.
- Phone numbers are personal data: no numbers in logs or URLs; the privacy notice and the provider's data terms need
  updating before use.

## 5. Replies

Stage 1 and 2 are **notifications, not conversations**. A named (alphanumeric) SMS sender cannot receive replies, so
every message says how to reach BSCJ. Two-way messaging needs a number, an inbox, opt-out keyword handling, response
expectations and somebody responsible; it is not part of Stage 1 or 2.

## 6. Provider setup, costs and rules (read 29 November 2026; confirm again before any approval)

Twilio is used as the worked example, not a chosen supplier.

| Item | What the official page says |
| --- | --- |
| SMS to a UK mobile | $0.056 per segment (160 characters; 70 if non-GSM characters), extra carrier fees possible; $0.001 for a message that ends "Failed" ([UK SMS pricing](https://www.twilio.com/en-us/sms/pricing/gb), "current as of November 2026") |
| Named sender | No lease fee, one-way. UK needs no pre-registration except protected IDs; generic words such as "Appointment" or "Reminder" are to be avoided; 11 characters ([UK guidelines](https://www.twilio.com/en-us/guidelines/gb/sms)). Suggested sender: `BSCJ GAS` (to be checked) |
| Number (only for replies) | Mobile $2.50 a month; inbound SMS $0.0075 |
| WhatsApp, Twilio's fee | $0.005 per message in or out, plus Meta's fee ([pricing](https://www.twilio.com/en-us/whatsapp/pricing), "September 2026") |
| WhatsApp, Meta's fee | Per delivered message, by category and country; since 1 October 2026 utility messages inside the 24-hour window are charged too ([Meta pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)). **The UK utility rate was not read** (it is in Meta's GBP rate card); Twilio's page still describes the older free-in-window rule |
| WhatsApp rules | Opt-in required, opt-outs honoured, only approved templates outside the 24-hour window, no sensitive identifiers ([policy](https://whatsappbusiness.com/policy/), updated 23 September 2026) |
| UK marketing law | Non-promotional appointment confirmations and reminders are "service messages", not direct marketing; any promotional content changes that ([ICO](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/direct-marketing-guidance/identify-direct-marketing/)). This does **not** settle the lawful basis under data protection law, which needs the owner's confirmation or advice |
| Spend controls | Twilio usage triggers only **notify** ([docs](https://www.twilio.com/docs/usage/api/usage-trigger)); they do not stop spending |

**Illustration only** (arithmetic, not a quote; USD, before VAT and carrier fees): 100 jobs a month, 3 messages each,
2 segments each (the link makes one segment unlikely) is 600 segments, about $34 a month by SMS.

Setup would need: a provider account (owner), billing, a sender ID, API credentials entered privately, a status webhook,
and for WhatsApp a Meta business portfolio, a WhatsApp business number, business verification as Meta requires and
approved templates.

## 7. Testing, limits and approval

1. **Local, free:** a stand-in transport in the test harness; unit and integration tests for content (no sensitive data),
   preferences, opt-out, duplicates, retries, uncertain outcomes, stand-down rules and the budget.
2. **Isolated live test (needs its own approval):** a separate test project and database, fictional jobs, only the
   owner's own mobile on an exact allowlist, code-enforced caps counted in the database like the email budget (suggested
   20 attempts and 12 accepted messages), and a prepaid balance with auto-recharge off. A balance running out stops new
   sends but is not a guaranteed ceiling, and usage reporting can lag.
3. Provider acceptance, delivery status and receipt on the handset are recorded separately.
4. Nothing is sent to a real tenant until Stage 1 has passed the isolated test and the owner approves release.

Approval would name: the provider, the sender ID, the test number, the message and spend limits, and who may send.

## 8. Questions before building

1. May existing tenants be sent SMS about an appointment their agency requested, or only tenants who have agreed? Who
   records that?
2. Which messages in Stage 1: invitation, confirmation, move or cancellation, day-before reminder?
3. How long should an SMS link stay usable?
4. Who handles the "tenant not reached" list, and how quickly?
5. Is there a monthly spending limit for live use?
