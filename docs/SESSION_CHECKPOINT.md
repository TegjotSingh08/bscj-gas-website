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

## Not yet done
1. P1: combined-vs-separate postcode conflict check; handover mapping-count
   inconsistency (docs/AGENCY_READINESS.md / V2_CURRENT_STATE.md); format-change
   warning for saved profiles; second synthetic agency import via saved profile.
2. P2: full journey on disposable Postgres with browser (not started).
3. P3: demo script, agency-meeting checklist, phone/desktop review (not started).
4. Gates: lint, typecheck, full test, build — run once at the end.

## Next action
Inspect how a combined address and a separate postcode column are reconciled
(`src/lib/portfolio/import/` rows/plan), add conflict surfacing + test.
