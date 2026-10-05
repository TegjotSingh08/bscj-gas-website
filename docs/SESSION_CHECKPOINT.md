# Session checkpoint — product-readiness pass (started 5 Oct 2026)

Branch `v2-compliance-platform`. Update this file at each commit; resume from
**Next action**.

## Facts corrected 5 Oct 2026 (owner-reported, not checked from here)
- Jagjeet's account exists (`singh.jagjeet1143@hotmail.com`); engineer profile saved.
- Connected certificate submission and admin retrieval succeeded on the
  deployed pilot; `TEST-NOT-VALID-ACCEPTANCE-02OCT2026` remains **unreleased**.
- Migration baseline **14/14 through 0013**. 0010/0011 are **not** outstanding
  (earlier lines in this file and the acceptance pack saying otherwise are history).
- Missing commercial decisions (agent pricing, VAT, bank, terms, renewal
  interval) **do not block a disposable demonstration**, which uses fictional
  configuration. They block *real* use only. The one remaining launch blocker
  that is not a decision is live evidence of a real agency completing the flow.

## Done
- **P1 XLSX review (reader).** Reproduced with Python-written workbooks
  (`test/fixtures/xlsx-independent/make.py`, regenerate with `python3`):
  - styled empty `<c/>` / empty `<row/>` swallowed the next cell/row (wrong
    value in wrong column) — fixed in `xlsx.ts`.
  - numeric character reference > U+10FFFF threw `RangeError` (upload crash) — fixed.
  - `date1904` workbooks read dates 4 years 1 day early — fixed.
  - formula cells were indistinguishable from typed values; now flagged
    (`Cell.formula/error`) and surfaced on the preview with the *spreadsheet*
    row number. Never evaluated.
  - total decompressed size was unbounded (512 × 32 MB) — 64 MB total cap,
    only `xl/*.xml|rels` parts inflated, duplicate names refused, ZIP64
    per-entry sentinels refused.
  - Verified safe by inspection: no DOM/entity expansion (only 5 standard
    entities), relationship targets are only archive keys (no fs / network).
- Tests: `xlsx.independent.test.ts`; `src/lib/portfolio/import/*.test.ts` green.

## Also done (same session)
- Address vs postcode-column conflict now **holds the row** in `auto` address
  mode (was: separate column silently won). `combined` mode remains BSCJ's
  deliberate override. Test that asserted the silent choice was updated.
- Saved-profile **format-change warning** (`describeProfileDrift`, shown on the
  preview as "does not match its saved settings"). Warns, never blocks;
  headings only. Previously claimed in docs but not implemented — corrected.
- Preview row numbers for workbooks ignored skipped blank rows — fixed
  (`sourceRows`), asserted as `[3, 5]` in the integration test.
- Handover mapping count corrected: Agency B is 6 of 8 headings matched, `PC`
  and `Email` unmatched (docs/AGENCY_READINESS.md).
- Agency B (second synthetic agency) XLSX: refused without profile → saved
  profile → preview → commit → reimport (0 created) → other agency isolated →
  no `outbound_email`/`job` rows from import. `onboarding.test.ts`, real actions
  against disposable PostgreSQL. Demo workbook:
  `docs/acceptance/xlsx/agency-b-portfolio.xlsx`.
- `docs/DEMO_SCRIPT.md`, `docs/AGENCY_MEETING_CHECKLIST.md`.

## Gates (5 Oct 2026, final commit)
lint 0 errors (1 pre-existing warning, `outbox.test.ts:299`); typecheck clean;
`npm test` 2441/2441; `next build` OK; `onboarding.test.ts` 21/21. The full
`test:integration` suite was **not** re-run this session (only onboarding);
`journey.test.ts` covers the rest of the connected journey and was untouched.

## Browser check (5 Oct 2026, disposable session, 375px width)
Driven through the real screens: admin sign-in → `/admin/organisations/<id>`
saved a profile (PC → postcode, Email → landlord email) → agency sign-in →
uploaded `agency-b-portfolio.xlsx` → "How we read your file (8 of 8 columns
used)", title row shown as skipped, 3 to add, no horizontal overflow.
**Mobile obstacle UNRESOLVED.** The upload form is ~2,700px below the top of
the page on a phone, under a long template reference list. A scroll-to-result
effect was added (`ImportWizard.tsx`) but that does not fix the placement; a
person still has to scroll that far to find the form. Fix needed: put the
upload form first and the template reference after/collapsed. The phone flow
is **not verified**. Not walked in a browser: confirm/reimport, the drift
warning, sheet chooser, desktop width, and everything after import
(booking → invoice; covered at service level only).

## Not done
1. **Browser-driven click-through of the rest of the journey** (see above) and
   a **desktop-width** review. The service-level journey is tested; the demo
   script lists the steps to do this by hand.
2. Wizard UI for the sheet/header chooser and failed-upload states were not
   re-driven in a browser (logic is tested through the action).
3. Full `test:integration` run.
4. ~~Namespace-prefixed XLSX~~ **Fixed 5 Oct 2026.** It was rejected (not silently
   empty). `unprefix()` in `xlsx.ts` now removes only the prefix the root binds
   to the spreadsheetml (or package-relationships) namespace; other namespaces
   with `row`/`c`/`t` elements are never read as data. Tests use
   `prefixed-namespaces.xlsx`. Remaining limit: a prefix rebound mid-document.

## Next action (resume after the allowance resets, in this order)
1. Move the upload form above the template reference on the import page (or
   collapse the reference); re-check at 375px.
2. `npm run browser:session`; browser-check confirm, reimport, the drift
   warning, sheet selection (multi-sheet workbook) and a failed upload.
3. Run the whole isolated journey at phone and desktop widths (`docs/DEMO_SCRIPT.md`);
   fix reproduced obstacles.
4. Run `npm run test:integration` once, no overlapping runs.
No pushes, deployments, live mutations, or release of the pending pilot
certificate. Do not claim readiness until step 3 is demonstrated.
