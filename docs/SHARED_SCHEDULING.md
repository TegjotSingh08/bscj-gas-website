# One diary for the website and the platform

27 December 2026. **Prepared, not switched on.** No live calendar, store or setting has been changed.

Today the website and the pilot use different Google calendars and different stores of held times. If tenants chose times
on the platform now, one could be given a time a website customer already has.

## What has to be shared

| | Why |
| --- | --- |
| **Google calendar** | Each site sees the other's booked visits |
| **Upstash store** | Each site sees times the other is holding while somebody fills in the form |

The platform now checks both. `/arrange-with-tenant` stays closed unless `BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID` equals
`GOOGLE_CALENDAR_ID`, `BSCJ_WEBSITE_HOLD_STORE` names the store in use, **and** `BSCJ_WEBSITE_DAY_PLACES` says the live
website holds the day's limit the same way. A missing setting keeps it closed.
`npm run preflight` shows a line called "One diary with the website".

The check relies on those three settings being true. It cannot look inside the website.

## Checked here

- The website's own hold code (the same in the live site and `36e366a`) and the platform's were raced against each other on one made-up store: 1,080
  attempts across every pair of services. **No time was held twice**, and each hid the other's held times.
- Tests fix the way a held time is written, so a change on one side fails.
- A visit already in the calendar always wins and is not touched.

- Both sites' own booking code was given the same 300 made-up calendars, for every service, on dates either side of both
  clock changes: 900 full lists of times and 10,800 attempts to hold a time. **Every answer was the same.**

**These are simulations.** They do not replace the acceptance checks on the released platform listed in
`TENANT_ARRANGING_CANDIDATE.md`.

## One set of rules

**Decided by the owner on 27 December 2026: the live website's rules, for both.** Now in the platform's code, not released.

| | Was, on the platform | Now, on both |
| --- | --- | --- |
| Hours | 10:00 to 22:00, last start 21:00 | 10:00 to 20:00, last start 19:00 |
| Most in a day | 10, customer bookings only | 8, counting every calendar entry that starts that day |

Already the same, and unchanged: open every day but Saturday, London time, 12 hours' notice, 30 days ahead, 45 or 60
minutes by service, 15 minutes between visits, times on the hour, and times held for 30 minutes.

The platform now runs the website's own slot code, copied without changes from the live version (`src/lib/booking/slots.ts`
at `ea3ccdd`). It also counts a visit it has booked but not yet written to Google, which the website never has.

**This applies to agency tenants and the office too**, once released to the pilot: they use the same booking code.

## Eight a day, across both

Before this, two people confirming different times in the same moment, one on each site, could make nine. Both sites now
run the same two files (`src/lib/booking/day-places.ts`, `daily-limit.ts`):

- Confirmations for one day take turns, using one short lock in the shared store.
- Each records a named place in that store **before** it saves or writes anything.
- The count is what Google reports, plus any place, or saved visit on the platform, that Google does not show yet. Each visit
  is matched by its time, so it is never counted twice. There is no running total.
- A refused or cancelled booking gives its place back. An unclear answer from Google keeps it, and it runs out by itself: five
  minutes for a website booking, thirty for a platform visit, renewed each time the platform retries Google.
- If the turn runs out while somebody is still confirming, they lose the place and are asked to try again.

**New behaviour:** if the store cannot be reached, bookings carry on from the calendar, except for a day's last place. That
one is not given out online, and the person is asked to call or WhatsApp.

**Result, on made-up accounts:** both sites' real code, run as two programs against one pretend calendar and store.

| Seven places gone, two different times confirmed together | Rounds | Outcome |
| --- | --- | --- |
| Tenant on the platform, customer on the website | 20 | One each time, eight entries. Each side won some |
| Two website customers | 10 | One each time |
| Platform booking page and website | 10 | One each time |
| **Tenant, and the website as it is live today** | 1 | **Both got in: nine.** The website has to take part |

Also: with six gone both succeed and the day is then full on both; a visit Google refused still counts on the website, and
once only after it is repaired.

To run it: `BSCJ_WEBSITE_ROOT=<website folder> node --conditions=react-server --experimental-test-module-mocks --import
./scripts/test-resolver.mjs --test test/integration/two-sites.test.ts`. Without that setting it is skipped.

## Order of release

**Step 1 is live since 27 December 2026.** The rest, with exact commits: `RELEASE_LOGIN_AND_TENANTS.md`.

1. Website, branch `work/public-day-limit`. Safe alone, and it merges without conflict with the marketing candidate.
2. Platform, still on its own diary. Steps for 1 and 2: `ROLLOUT_2026-12-29.md`.
3. The switch below, with `BSCJ_WEBSITE_DAY_PLACES=shared-1` set **only after checking that step 1 is live**.
4. The live acceptance checks in `TENANT_ARRANGING_CANDIDATE.md`, then tenant arranging.

**Until step 3 is finished the limit is not protected across both sites, and must not be described as if it were.** Before
taking step 1 off the website, close tenant arranging and remove the setting.

## Switching over, when approved

1. The website with the shared daily limit is live, and so is this platform version.
2. Check that no job on the platform has a visit still to come. On 27 December there were none, so nothing has to move.
3. Tell everyone that **practice bookings on the pilot must stop**. From here they would land in the real diary.
4. In the platform's settings: the website's calendar in `GOOGLE_CALENDAR_ID` and `BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID`,
   the website's Upstash store, its host name in `BSCJ_WEBSITE_HOLD_STORE`, and `BSCJ_WEBSITE_DAY_PLACES=shared-1`. The platform's Google service account
   needs "Make changes to events" on that calendar. Redeploy.
5. Look only: website visits show as taken on the platform.

**What else changes:** a website booking added to the platform could then be moved or cancelled from the platform. Today it
is read only.

**To undo it:** put the old values back and redeploy. Before that, finish or move any visit booked through the platform in
the meantime: its entry stays in the website's calendar.

## Known limits

- If the Upstash store is down, both sites rely on the calendar check alone. Two people confirming in the same moment
  could both get the same time. That is already true of the website by itself. The day's last place is not given out.
- An entry somebody adds to Google by hand is not stopped by the limit. It counts from then on.
- After a visit is moved, its old entry counts until it is removed from Google, usually moments later.
- If Google cannot be reached when a tenant confirms, the platform keeps the visit and retries. The website cannot see it
  until the entry is written, so after 30 minutes it could offer that time.
- Attempt limits are counted by internet address, so somebody using both sites uses up one allowance.
