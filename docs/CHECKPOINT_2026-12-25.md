# Checkpoint: A to E programme, 25 December 2026

No secrets or customer details in this file. Nothing below has been pushed, deployed or applied to a live database.

| | |
| --- | --- |
| Joining branch | `~/Projects/bscj-work-system`, `work/system-baseline` |
| Started from | `f60b159` (pilot runs `a0ddcc1`; public site `ea3ccdd`) |
| Database change | `0022`, commit `6df5cf9`. Additive, reversible, 56 migration and harness tests pass. **Not on the pilot** |
| Package A | Worker copy `build/srcbook`, branch `work/v2-srcbook`: website-booking source and action safety |
| Package B | Worker copy `build/fwbill`, branch `work/v2-fwbill`: approved further work on invoices |
| Packages C, D | Not started. Briefs written: `docs/worker-briefs/CD.md` |
| Package E | Part done, `3cce557`: refused sign-ins logged (21 tests pass), dashboard grid fix (not yet re-measured). CSV formula protection already existed |
| Written | `docs/EXTERNAL_ACCEPTANCE.md`, not run |

Worker copies are under `/private/tmp/claude-501/s/934154921450/scratchpad/build/`, with the briefs `BRIEF.md` and `AB.md`. Their commits are
in this repository's branches even if those folders are cleared.

**To carry on:** look at `git log work/v2-srcbook` and `work/v2-fwbill`, finish what each brief lists as missing, merge both here, then run
types, lint, unit, integration and build once. After that C (agency notifications), then D (renewal follow-up), then E.

**05:20, 25 December:** the five-hour allowance was almost used up. Neither worker had made a commit yet; look for unfinished edits in
both worker copies with `git status` before doing anything else, and do not clear those folders. Then tell each worker to carry on.
