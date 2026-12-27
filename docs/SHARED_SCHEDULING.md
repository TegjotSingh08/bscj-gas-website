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
`GOOGLE_CALENDAR_ID` **and** `BSCJ_WEBSITE_HOLD_STORE` names the store in use. A missing setting keeps it closed.
`npm run preflight` shows a line called "One diary with the website".

The check relies on those two settings being true. It cannot look inside the website.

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

## Switching over, when approved

1. Release the platform with the shared rules above. The website needs no change.
2. Check that no job on the platform has a visit still to come. On 27 December there were none, so nothing has to move.
3. Tell everyone that **practice bookings on the pilot must stop**. From here they would land in the real diary.
4. In the platform's settings: the website's calendar in `GOOGLE_CALENDAR_ID` and `BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID`,
   the website's Upstash store, and its host name in `BSCJ_WEBSITE_HOLD_STORE`. The platform's Google service account
   needs "Make changes to events" on that calendar. Redeploy.
5. Look only: website visits show as taken on the platform. The live website needs no change.

**What else changes:** a website booking added to the platform could then be moved or cancelled from the platform. Today it
is read only.

**To undo it:** put the old values back and redeploy. Before that, finish or move any visit booked through the platform in
the meantime: its entry stays in the website's calendar.

## Known limits

- If the Upstash store is down, both sites rely on the calendar check alone. Two people confirming in the same moment
  could both get the time. That is already true of the website by itself.
- Only the platform makes confirmations for one day wait for each other. The two sites confirming different times in the same
  moment could take a day to nine. One time cannot go to two people that way: the hold stops it.
- After a visit is moved, its old entry counts until it is removed from Google, usually moments later.
- If Google cannot be reached when a tenant confirms, the platform keeps the visit and retries. The website cannot see it
  until the entry is written, so after 30 minutes it could offer that time.
- Attempt limits are counted by internet address, so somebody using both sites uses up one allowance.
