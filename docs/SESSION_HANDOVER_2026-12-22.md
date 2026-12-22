# Session handover, 22 December 2026

The one current summary. Nothing was pushed, deployed, migrated, sent or changed on any live system.

## Where things stand

| | Position |
| --- | --- |
| Public website | Old homeowner site, `ea3ccdd`. Unchanged and working |
| New agency website | Corrected and ready for the owner to review. Not public |
| Pilot | **Broken since 16 December**: the build expects database changes that were never made. By our local reproduction nobody can sign in |
| Portal, engineer and office system | Works locally from import to paid invoice, with stand-ins for calendar and email. Not proved live |

## Branches (local only)

| Folder | Branch | From | Contents |
| --- | --- | --- | --- |
| `~/Projects/bscj-work-marketing` | `work/marketing-claims-quality` | `711c498` | Claims, readability, phone layout, checks, release steps |
| `~/Projects/bscj-work-system` | `work/system-baseline` | `85adf19` | Four fixes, pilot recovery, demo script, this file |

The marketing records are in that folder's `docs/session-2026-12-22/` (claims, checks, measurement, before
and after) and `docs/MARKETING_RELEASE.md`. `~/Projects/bscj-gas-website` and
`~/Projects/bscj-release-marketing` were not edited.

## Decisions for the owner

1. **Pilot: go back or go forward?** `docs/PILOT_RECOVERY.md`. Recommended: back now, forward later.
   Worth deciding before 23 December, 02:32 UTC, **if anyone may have booked on the pilot address**.
2. **Publish the new website?** Steps in `docs/MARKETING_RELEASE.md` on the marketing branch.
3. **Four claims to confirm**, including insurance: `docs/session-2026-12-22/CLAIMS.md`.
4. **Privacy page** wording is out of date on the live site too: same file.
5. **Certificate blanks.** A certificate can be released with make, model, flue type or "landlord's appliance"
   blank, and the office is not told. Whether any must be filled in is for the engineer to say. Not changed.

## Fixed in the system branch

| Commit | Fault | Fix |
| --- | --- | --- |
| `2d785e3` | A message interrupted on its fifth attempt was stuck for good: not sent, not retryable | Marked failed, so the office can see and retry it |
| `0a2f761` | The office was told a blank landlord address "does not block the release" beside a notice saying it does | All screens state the rule. The rule is unchanged |
| `bddcb61` | Search engines could list the pilot | `noindex` for the pilot's exact address only, once deployed |
| `57d3b7a` | Stopping the demo left a file that could make the next stop signal another program | Removed first |

Not copied between branches: the readability colours. The portal uses the same palette and needs its own
visual check; bring them across when the website is merged into this branch.

## Checks on the system branch

| Check | Result |
| --- | --- |
| Before any change (`85adf19`) | Unit 2,715, integration 693, types, lint, build: all passed |
| After the code fixes | Unit 2,720, integration 698 plus the one added afterwards, types, lint, build: all passed |
| Browser rehearsal, stand-in providers, fictional data | Sign-in, import, repeat import, booking, tenant scheduling, engineer record, correction, release, renewal, agency separation, invoice, void, payment, certificate email: passed |
| Old pilot build on the new database | Passed, apart from two checks that count database changes |

Local PostgreSQL 18 and macOS only. "Works locally" is not "ready for real customers".

## Still needs the real services

Sign-in on the pilot; one real calendar appointment made and cancelled; one real email received; a real
certificate reviewed by the engineer; a database restore in Neon. Each needs its own permission.

## Known and left alone

- At 200% browser text size on a small phone, the new home, demo request and booking pages scroll sideways.
- The invoice prints an empty "Due:" when no date is set. Single-job payment terms are still undecided.
- Local `main` holds `6bd7c91` (longer hours, higher limit). Not approved, not in either branch as new work;
  the system branch has always contained it.

## Other notes

Outreach wording: `docs/OUTREACH_FACTS_2026-12-22.md`. Demonstration: `docs/DEMO_PACK.md` (three minutes) or
`docs/DEMO_SCRIPT.md` (whole journey).
