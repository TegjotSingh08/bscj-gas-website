# Packages C and D (read BRIEF.md first; this file wins where they differ)

Base: the lead's joined A+B. No schema or `drizzle/` edits. Read narrowly, commit after each step, no essays. Do not run `next build`,
a dev server or a browser. Run your own integration file plus the existing ones named.

## C. Telling an agency it is needed. Worktree `build/agencytell`, branch `work/v2-agencytell`
You own: `src/lib/notifications/*`, `src/lib/email/*` (new renderer), a new `src/lib/agency-notices/*`, small additions to the office
job page's further-work and appointment panels, `src/lib/jobs/attention.ts` (only if needed), `test/integration/agency-notices.test.ts`.
Do NOT touch `src/lib/invoices`, `src/lib/renewals*`, `src/lib/jobs/batch*`, the portal compliance pages.

Office-triggered emails to the agency, through the existing outbox. Nothing is sent unless an administrator presses a button for that one message.
Three reasons only:
1. `approval`: further work on the job is waiting for the agency's answer (state "awaiting").
2. `access`: the job cannot go ahead until the agency gives something (no reachable tenant or no access arranged: derive this from
   existing facts in `attention.ts` / `access/service.ts`; if nothing is outstanding the button is not offered).
3. `cancelled`: the office cancelled the appointment or job. This is for the agency; the tenant's own cancellation email already exists and is untouched.

Rules
- Recipient: an active user of the job's own organisation, or the organisation's existing contact address, whichever the existing `agent`
  recipient already resolves to. Show the resolved name/address in the preview. No address: say so and give the phone number, no button. Private jobs: not offered.
- Preview first (subject, recipient, what it says), then a separate send press. Send carries what was previewed; if the address, item, figure or
  appointment changed, refuse and show the new preview.
- The email: job reference, property's first line and postcode, one sentence on what is needed, a link to the portal page (ordinary sign-in link,
  no token, grants nothing). No tenant name or contact, no key-safe or access notes, no engineer name, no reasons typed by the office. For approval say an amount
  is waiting and to sign in to see it; do not put the figure in the email.
- Key: reason + the exact thing (remedial id + figure asked; job + appointment start for a cancellation; job + a hash of what is outstanding for access) so
  a double press or two people make one row. A deliberate second reminder is allowed only after the first was accepted and at least 24 hours have passed.
- At send time (the worker, before any provider call) check again: item still awaiting at the same figure; still cancelled and not rebooked; access
  still outstanding; organisation active; same recipient. Otherwise mark `cancelled` with a plain reason through the existing superseded pattern.
- Uncertain sends follow `retryDuplicationRisk` / `retryOutlook` exactly as other kinds. No new retry logic and no automatic second message.
- States on the job page: queued, accepted by the email provider (not "delivered"), failed, no longer needed. Failed ones already appear in the attention
  list and Emails page: make sure the new kinds have readable labels there and in the timeline.
- Nothing automatic. No setting to turn on automatic sending. No text messages for agencies.
Existing files to run at the end: `outbox-recovery`, `cancellation-notice`, `remedials`.

## D. Renewal follow-up. Worktree `build/followup`, branch `work/v2-followup`
You own: a new `src/lib/renewal-followup/*`, a new office page `src/app/admin/renewals/follow-up/**` (or the nearest existing renewals route: look first), one nav or
link addition, small pure additions to `src/lib/jobs/batch-*.ts`, `test/integration/renewal-followup.test.ts`.
Do NOT touch `src/lib/notifications`, `src/lib/invoices`, the date calculation, or the portal's batch pages beyond a shared helper.

First look at what exists: the office renewals page, `outstanding-renewals` tests, the portal's batch request (`/portal/compliance/request`), `batch-*.ts`,
the due-work queries. Build only the missing action layer for the OFFICE:
1. A queue for one agency at a time (the office chooses it): overdue, due within the chosen window, and no date on file. The default window is whatever the existing
   view uses. Each row: address, service, date or "No date on file", work already in hand (with a link), and what is missing before a visit could be arranged
   (no tenant contact, no access, no landlord details if those are required today). Counts agree with rows and leave out inactive or archived properties,
   test marks and superseded cycles. "Could not be read" is never zero. "No date" is never described as compliant or non-compliant.
2. The office ticks rows, sees a preview (which properties, the service, the agency's agreed price as the portal would show it, what will be skipped and why, the
   missing items), then confirms separately. It must record that the office raised the request on the agency's instruction: a required short "who at the
   agency asked, and when" line, kept on the activity/audit. No request without it.
3. Confirming goes through the existing batch-request service (extend it to accept an office actor with an explicit organisation; keep the agency path identical).
   Every row is re-checked at that moment: due state, property active, agency active, existing work, price readable. Same limit of 25. Retries and two people
   pressing at once make one job for each property and service.
4. It sends nothing itself beyond what the existing batch service already does; check what that is (tenant invitations) and make the preview say it exactly. If the existing
   service queues a tenant email, the office page must offer it off by default, or say plainly before confirming that it will be queued.
5. Any follow-up timing not agreed by the owner is shown as "Proposed, not agreed" and does nothing.
6. CSV of the queue only if the existing export helper makes it a few lines: same columns and formula protection, no tenant details or access notes.
Existing files to run at the end: `batch-request`, `outstanding-renewals`, `records-export`.
