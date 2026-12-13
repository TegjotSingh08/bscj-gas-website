# Tenant SMS / WhatsApp messaging: status and plan (13 December 2026)

**Status: not built.** This milestone was scoped after the paid-invoice safeguard and the portfolio-update work, which took
the available session. Nothing sends, nothing is configured, no provider account exists. Email remains the only tenant channel.

## What is needed before building (decisions and facts not verified here)

I have **not** compared providers against current official documentation in this session, so no provider, price or
template-approval claim is made. Before any build, verify from the providers' own pages: UK per-message price and
recurring (number, template or monthly) charges; sender registration and WhatsApp Business verification lead time;
whether the existing BSCJ number can be moved to the WhatsApp Business API without losing its current WhatsApp use
(registering a number on the API generally disables the ordinary app on it, so a **separate** number is likely safer);
delivery-status callbacks and signature verification.

## Design (when built)

- One provider, one primary channel; disabled by default behind a flag; test credentials separate from pilot.
- Reuse the existing tenant-scheduling outbox and secure link; add a per-tenant explicit channel preference
  (email / mobile / office-contact), with validated E.164 mobile numbers. No default of both; no silent fallback.
- Events: invitation, confirmation, change/cancellation, reminder (only if the existing reminder trigger can be reused).
  Dedupe by (tenant, event, appointment); cancel or reschedule voids queued reminders.
- Status recorded separately: queued, provider-accepted, delivered, failed, tenant action. Verified callbacks; duplicate and
  out-of-order events handled; bounded retries and a spend cap; no tokens in logs; never key-safe codes or access details.
- Replies: not monitored unless agreed; each message says to call or WhatsApp the office number. Never discard silently.
- Office view: missing numbers, failed deliveries, tenants needing office contact.

## Future, separate milestone (documented only)

WhatsApp issue triage for tenants: tenant/property relationship without exposing other records, collect issue and photos,
structured case in the agency dashboard with reference, assignment, status and human handover, complaints distinct from
repairs, a reviewed urgent-escalation policy. It must never certify safety, dismiss a complaint, promise attendance or
imply 24/7 human monitoring.

## Real-test approval package (to present before any send)

Provider and channel rationale; account, number and template setup; verified costs and a non-hard-cap warning; the exact
test recipient number for the owner to confirm (the email test inbox is **not** permission); maximum messages and provider
attempts; acceptance steps; cleanup.
