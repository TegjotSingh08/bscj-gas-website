# "Ask BSCJ to arrange a time with my tenant": release candidate

27 December 2026. **Prepared, switched off, not published.** Nothing has been pushed, deployed, migrated or sent.

| Part | Branch | Built on |
| --- | --- | --- |
| Platform: request page, tenant journey, office queue | `work/tenant-arranging` | `783d3fd` (`work/system-baseline`) |
| Website: the shared limit of eight a day | `work/public-day-limit`, `5c46770` | `ea3ccdd`, the live version |
| Website: the two choices | `work/public-tenant-option`, `164e602` | `36e366a`, the public candidate |

No database migration is needed. The ordinary public release does not depend on any of these branches. **Tenant arranging
depends on `work/public-day-limit` being live on the website first.** It merges without conflict with the public candidate
and with the two choices, and the tests pass on both combinations.

## Where the two meet

A plain link. The website's second choice opens `/arrange-with-tenant` on the platform. The website sends nothing, stores
nothing and holds no key. The platform sets the price, checks every answer and keeps the record.

## What happens

1. **Landlord** picks a service, sees the price, gives the property and tenant details, and gets a reference. It says
   "Awaiting tenant booking" and "This is not a confirmed appointment yet. No time has been reserved."
2. **Office** gets an email with the reference only, and sees the request under To arrange. **Nobody is contacted until
   the office accepts it.** Anyone can type anything into a public form, so this check is what stops strangers using it to
   email tenants.
3. **Tenant** gets a private link by email, or a message the office prepares and sends by hand. They confirm the postcode
   and choose a time. They see no price anywhere, including in the page data.
4. The time is held for 30 minutes, then booked. The landlord is told. The landlord is the customer and the payer.

A prepared or copied message is not counted as sent. Only "Mark contacted" records contact, with the time.

## Before it can be switched on

**Must be done first**

1. **One diary.** The website and the pilot platform use different Google calendars and different hold stores. A tenant
   could be offered a time a website customer already has. The platform must use the website's calendar **and** its Upstash
   store, and the live website must hold the day's limit with the same code. The page refuses to open unless settings say all three. Both now follow the live
   website's rules: 10:00 to 20:00, eight a day counting every calendar entry. Plan, checks and way back: `SHARED_SCHEDULING.md`.
   Agency tenants are held to the same rule from the version in `RELEASE_LOGIN_AND_TENANTS.md`. The live version, `0d538d0`, does not have that lock.
2. **Terms.** When the contract is made, how the 14-day right to cancel works, and the wording beside the "Send request and
   agree to pay" button. Needs an adviser. The platform's `/terms` and `/privacy` must match the website's.
3. **Tenant privacy page** (`/schedule/privacy`): wording to approve. The subcontractor's data-protection role is not settled
   and there is no written agreement: `SUBCONTRACTOR_AGREEMENT_DRAFT.md`.
4. **Somebody to work the queue.** A request waits until the office accepts it.

**Settings, when approved**

| Where | Setting |
| --- | --- |
| Platform | The settings in `SHARED_SCHEDULING.md` first, then `BOOKING_NOTIFICATION_EMAIL` and `BSCJ_TENANT_REQUESTS=1` |
| Website, last of all | `BSCJ_TENANT_REQUEST_ORIGIN` = the platform's address, then rebuild |

**To confirm:** a tenant who has not replied after **3 days** comes back to the office's list. That figure is a proposal.

## Acceptance checks on the released platform

With a made-up landlord and tenant whose email addresses belong to BSCJ, and the owner's go-ahead for real messages:

1. Page closed before the switch, open after. Website bookings appear as taken times.
2. Send a request. One job, one office email, nothing to the tenant, nothing in the calendar.
3. Accept it. One tenant email, link works, wrong postcode refused, no price shown.
   On a day with seven entries, confirm one time on each site together: one is refused and the calendar shows eight.
4. The last time offered is 19:00. Choose a time. One calendar entry, landlord told, that time gone from the website.
5. Press the tenant link again: it says already booked. Cancel the job: it says cancelled, and the calendar entry goes.
6. Only then set the website's link.

## To undo it

Remove the website's link and rebuild, then remove `BSCJ_TENANT_REQUESTS`. New requests stop. Existing jobs, links and
appointments stay in the office queue and can be finished or cancelled there.

## Known limits

- If Google cannot be reached for longer than the 30-minute hold, the time could be offered again until the entry is
  repaired. The job shows under Reconciliation.
- Limits: 5 requests a day from one connection, 40 a day in all. Repeats of the same request return the first reference.
- No texts or WhatsApps are sent by the system.

## Checks

All on this computer with made-up people and fake calendar, storage and email. This is not proof about the live accounts.

- 2,907 unit tests and 975 database tests pass (29 of them for this feature, 11 for what an engineer can read), and 6 more
  that run this and the website's code together: `SHARED_SCHEDULING.md`. Types and the
  production build pass; lint has no errors.
- `test/integration/tenant-requests.test.ts` covers the same form sent twice at once, two tenants choosing one time, an
  entry already in the calendar, a failed calendar write, a failed email retried without a second one, no price or
  contact details reaching the tenant, a reference alone being refused, and the daily limits.
- The whole journey in a browser: 54 pages and data responses on the tenant's side, no price in any; no link in any
  referrer; nothing requested from another site. The built scripts for the tenant pages hold no prices either.
- Not checked: a real phone, a screen reader, the live accounts.

Pictures: `docs/session-2026-12-27/tenant-evidence/`. Picture 4 was taken before the hours changed and may show 20:00 and
21:00, which are no longer offered. Picture 6 shows the times now, picture 7 a closed job on the engineer's screen.
