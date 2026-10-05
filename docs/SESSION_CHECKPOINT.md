# Session checkpoint — product-readiness pass (started 5 Oct 2026)

Branch `v2-compliance-platform`. Update this file at each commit; resume from
**Next action**.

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
Obstacle found and fixed: the result appeared far below the fold (upload
form is ~2,700px down on a phone) — the wizard now scrolls to it
(`ImportWizard.tsx`). Not walked in a browser: confirm/reimport, the drift
warning, sheet chooser, desktop width, and everything after import
(booking → invoice; covered at service level only).

## Not done
1. **Browser-driven click-through of the rest of the journey** (see above) and
   a **desktop-width** review. The service-level journey is tested; the demo
   script lists the steps to do this by hand.
2. Wizard UI for the sheet/header chooser and failed-upload states were not
   re-driven in a browser (logic is tested through the action).
3. Full `test:integration` run.
4. Not assessed: XLSX with namespace-prefixed elements (`<x:row>`), which some
   writers use — such a file reads as empty and says "every sheet is empty".

## Next action
Run `npm run browser:session`, follow `docs/DEMO_SCRIPT.md` at 375px and
desktop width in the in-app browser, fix what obstructs, then run
`npm run test:integration` once.
