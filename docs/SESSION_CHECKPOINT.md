# Session checkpoint — product-readiness pass (5 October 2026)

Branch `v2-compliance-platform`. Nothing pushed or deployed. Read
`docs/READINESS_MATRIX.md` for the implemented / demonstrated / live / owner
split, and `docs/DEMO_SCRIPT.md` for the steps.

## Owner-reported facts (not checked from here)
- Jagjeet's account exists (`singh.jagjeet1143@hotmail.com`), profile saved.
- Connected certificate submission and admin retrieval succeeded on the pilot;
  `TEST-NOT-VALID-ACCEPTANCE-02OCT2026` remains **unreleased** and was not
  touched.
- Migrations 14 of 14 through `0013`. No migration was added in this pass.
- Missing commercial decisions do not block a disposable demonstration (fictional
  configuration is used); they block *real* use only.

## What was done this pass

**XLSX reader** (`src/lib/portfolio/import/xlsx.ts`, `zip.ts`)
- Rewritten on `saxes` (namespace-aware SAX; new dependency, +2 packages).
  Elements match by namespace URI + local name, so a prefix rebound below the
  root, a foreign `row`/`c`/`t`, and root-declared prefixes are all handled by
  scope, not by regex. DOCTYPE entities (internal or `SYSTEM`), undeclared
  prefixes and invalid character references fail explicitly (`malformed_xml`).
  **The earlier "namespace rebinding unresolved" limitation is closed.**
- Earlier fixes kept: swallowed `<c/>`/`<row/>`, 1904 dates, formula/error
  flags, 64 MB total expansion cap, only `xl/*.xml|rels` inflated, duplicate and
  ZIP64 entries refused, source row numbers carried through blank rows,
  address-vs-postcode conflicts held, saved-profile drift warning.
- Independent fixtures: `test/fixtures/xlsx-independent/make.py`.

**Import UI**: upload form first, reference in an expandable guide; no sheet
pre-selected; chooser cards no longer overflow at 375px; refusal copy no longer
tells agencies to map columns; "Import another file" does a full load.

**Journey fixes** (found by walking the screens): portal job status words;
renewal "Source" label for a released certificate; generator banner no longer
claims a draft can be saved before the visit starts.

**Harness**: `BSCJ_STUB_PROVIDERS=1 npm run browser:session` enables the existing
in-process Google/Redis/Resend stub in the disposable session (opt-in).

## Browser evidence (disposable DB, stubbed providers, fictional data)
Walked through the real screens: profile save → XLSX import (single, multi-sheet,
header chooser, drift warning, failures) → confirm → reimport (0 added) → rival
refused → agency booking (double-click: 1 job) → tenant scheduling at desktop
and 375px (wrong postcode refused; double-confirm: 1 booking, 1 calendar event)
→ admin allocation → engineer on site → connected record (draft drift update,
signature, submit; server PDF inspected) → submission issued nothing and moved no
renewal (0 certificates, 0 cycles) → admin opened PDF (gate), released → renewal
2027-10-04 only then → agency opened PDF (200), rival 404, anonymous 401 → invoice
(refused without business details/billing address; issued with typed `ISSUE`;
`BSCJ-001000`; one live invoice per job; agency sees it Outstanding with PDF) →
invoice emails queued and "sent" via the stub → marked paid (admin view).
Phone-width: import page, tenant flow, agency job/property/book, admin job,
engineer job, generator (page does not overflow; the appliance table scrolls
inside its box).

Harness note: in the 375px emulation some tool clicks at lower page positions
did not register (viewport reports `innerHeight` 1122 vs 812); the controls
themselves work (a JS `.click()` submitted them). Not an app defect.

## Gates (5 Oct 2026, run once, sequentially, after the browser environment was stopped)
`npm test` 2449/2449; `npm run typecheck` clean; `npm run lint` 0 errors (1 old
warning, `outbox.test.ts:299`); `npm run build` OK; `npm run test:integration`
316/316 (one process, no overlapping runs).

## Not demonstrated
Invoice void; agency view of a *Paid* invoice; certificate email delivery; boiler
service / bundle products; engineer **completion** and admin release at phone
width (the second record, `BSCJ-VHFWT3`, was taken only to allocation and the
engineer's job/generator screens); a keyboard-only walk beyond the import page.

## Open product questions (details in the matrix)
Tenants without an email get no invitation/confirmation; a record can be
submitted with a blank landlord address; invoice payer (landlord) vs the agency
portal's "invoiced <agency>" wording; invoice VAT is fixed in code as "Not
registered"; the agency job list shows the raw lifecycle word.

## Next action
Owner acceptance on the pilot is the read-only smoke check in `docs/RELEASE_HANDOVER.md` (the demo script is **disposable-environment only**); it is not part of this
branch. Remaining local work, if wanted: walk invoice void and a Paid invoice
from the agency side, certificate email send, and the engineer/admin completion
steps at 375px (`BSCJ_STUB_PROVIDERS=1 npm run browser:session`).


---

# Final pass (5 October 2026, later) — supersedes "Not demonstrated" and
# "Open product questions" above where they differ

Read `docs/READINESS_MATRIX.md` (the authoritative split) and
`docs/DEMO_SCRIPT.md`.

**Gates, once, sequentially, after the browser services were stopped:**
`npm test` 2464/2464; `npm run typecheck` clean; `npm run lint` 0 errors (1 old
warning, `outbox.test.ts:299`); `npm run build` OK; `npm run test:integration`
323/323 (includes new `tenant-contact`, `boiler-service`, and a stub-boundary
test).

**Done this pass:** agency invoice "Billed to" wording; customer-facing job
status labels everywhere; tenant-contact recovery (open jobs follow a replaced
tenancy; resend cannot queue a second invitation; BSCJ and the agency are told
what blocks delivery and the `/schedule` route); blank landlord address prompt
and reviewer note (never required, never copied); boiler-only jobs no longer
inherit CP12 screens/wording/draft; message labels; stub boundary hardened.
Journeys demonstrated: engineer flow at 375px through admin release, certificate
email, paid and voided/replacement invoices, boiler-only and bundle, keyboard
walk (sign-in, booking, tenant lookup).

**VAT** is a confirmed decision (16 Sep 2026) modelled as configuration — the
earlier "hard-coded assumption" framing was wrong and is corrected in the matrix.

**No migration, no configuration change, nothing pushed or deployed.**

**Next action:** none required on this branch. Deployment follows
`docs/RELEASE_HANDOVER.md`; remaining local ideas are product
questions listed at the end of the matrix.


---

# Tenant-identity correction (5 October 2026, latest)

Commit `d9154cd` made email correction work by repointing every open job to a
newly created tenancy — which also fired when a different person moved in.
**Replaced.** What stands now:

- `updateTenancyContact` edits the same tenancy in place (prefilled form;
  compare-and-set on `updated_at`; audit records field *names* only). Waiting
  messages read the corrected value, so the original pending invitation goes
  once and no second one is queued.
- `replaceTenancy` moves nothing. Concurrent replacements of one property are
  serialised on the property row (a deterministic test fails without it; I could
  not reproduce an actual double-open outcome in the harness, so this is a
  proven-necessary guard rather than a reproduced production failure).
- A job whose tenancy has ended: outbox parks tenant messages as
  `tenant_replaced` (never sent to the old or the new occupant), tenant
  self-service refuses (generic message), the engineer sees a notice and no old
  number, the certificate prefill offers no occupier, "send again" is refused,
  the agency job page offers **Use the current tenant for this job**
  (`reassignJobTenant`: one job, compare-and-set, old links revoked, any
  appointment kept, not for in-progress/finished/cancelled, other agencies get
  not-found). Vacancy leaves jobs with the old tenancy and offers no target.
- Not changed, by design: saved certificate drafts keep what the engineer
  typed; already-sent messages and the audit history are untouched; nothing
  infers identity from a matching name or email.
- Tests: `test/integration/tenant-contact.test.ts` (17, including two-backend
  concurrency and a held-lock proof), plus unit tests for the resend guard,
  queue state and prefill.
- Browser (disposable): Path A (prefilled correction; the original invitation
  went once to the corrected address; one open tenancy) and Path B
  (replacement; banner; old door closed; admin note; engineer notice; explicit
  reassignment; links revoked; audit).
- Open: after reassigning, the success message disappears with the banner (the
  job simply stops showing it); vacancy was covered by integration tests, not
  walked in the browser.

**Gates for this correction (run once, after the disposable services were
stopped):** `npm test` 2467/2467; typecheck clean; lint 0 errors (1 old
warning); build OK; `npm run test:integration` 337/337.
