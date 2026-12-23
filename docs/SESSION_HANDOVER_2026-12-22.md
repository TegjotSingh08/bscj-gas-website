# Session handover, 22 December 2026 (updated 23 December 2026)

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
   Going back is prepared and awaits approval. Whether the broken build
   missed any booking is **unknown**: free availability does not rule it out, the pilot's Redis and calendar setting
   have not been seen, and notes from its first days may already have expired.
2. **Publish the new website?** Steps in `docs/MARKETING_RELEASE.md` on the marketing branch.
3. **Claims**: years of experience, same-day certificates and insurance are off the new website. Who contacts
   tenants, and how, is still to be decided: `docs/session-2026-12-22/CLAIMS.md`. **This branch's own public pages
   still carry the old claims** until the website is merged into it.
4. **Privacy page** wording is out of date on the live site too: differences, proposed wording and the
   facts to confirm are in `docs/session-2026-12-22/PRIVACY.md`.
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
| Old pilot build on the new database | 17 of its 21 integration files passed, apart from two checks that count database changes |
| Later, with the invoice and certificate fixes | Unit 2,724 of 2,724, types, lint (one old warning). 698 is the last full integration run, and the one later test was run only with its own file (6 of 6) |
| 23 December 2026, on the code of `aa7c1fc` | Production build passed. Invoice and document unit tests 341 of 341. The 11 integration files on invoices, billing, certificates, engineers and pilot recovery: 223 of 223. The full integration set was **not** rerun: the latest changes touch only how the two PDFs are drawn, and no schema, query or stored record |
| Certificate PDFs, 23 December 2026, invented data | `TEST-NOT-VALID` and `DEMO-NOT-VALID` both carry the warning bands and watermark. An ordinary number has none, and its page image is identical to the one drawn before the change |

Local PostgreSQL 18 and macOS only. "Works locally" is not "ready for real customers".

## Still needs the real services

Sign-in on the pilot; one real calendar appointment made and cancelled; one real email received; a real
certificate reviewed by the engineer; a database restore in Neon. Each needs its own permission.

## Known and left alone

- 200% text: fixed on the marketing branch only, now including every booking step.
- Single-job payment terms are still undecided. The invoice now leaves out "Due:" when no date is set.
- Local `main` holds `6bd7c91` (longer hours, higher limit). Not approved, not in either branch as new work;
  the system branch has always contained it.

## Other notes

Outreach wording: `docs/OUTREACH_FACTS_2026-12-22.md`. Demonstration: `docs/DEMO_PACK.md` (three minutes) or
`docs/DEMO_SCRIPT.md` (whole journey).
