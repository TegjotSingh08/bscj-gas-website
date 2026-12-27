# Release: one Login, then tenants choosing their own time

Prepared 27 December 2026. It replaces stage 2 and stage 3 of `ROLLOUT_2026-12-29.md`.

> **Stages A and B were approved and released on 27 December 2026. C and D are not approved.**
>
> | | Serving | GitHub record | Vercel address | Go back to |
> | --- | --- | --- | --- | --- |
> | Platform, 22:52 UTC | `0e2a3f5` | 8889956476 | `bscj-v2-pilot-ikaxlo636-tegjotsingh08.vercel.app` | `bscj-v2-pilot-qspuobplm-tegjotsingh08.vercel.app` |
> | Website, 23:24 UTC | `ccf7342`, files identical to `d118d2f` | 8890406878 | `bscj-gas-website-18fbzh9vo-tegjotsingh08.vercel.app` | `bscj-gas-website-i5q3w9cvf-tegjotsingh08.vercel.app` |
>
> Checked: 16 public addresses open, private ones are not found on the website, every Login goes to the platform's page, prices as before,
> times offered for all three services, the landlords' second choice is not shown, `/arrange-with-tenant` is closed on both. The booking
> ending P0 is identical before and after. Between the two readings the platform's records differ only in two sign-in times.
> Owner: dashboard, website bookings and the tenant lock look right. The engineer's own account signed in at 22:56 UTC; what was on
> its screen has not been reported. **Not checked live: an agency signing in** (last did so in October; tested here only).
>
> **Then `177eda1`, approved and released on the platform at 23:29 UTC**: cancelled website bookings out of the main list and a clearer "Mark as a
> test" button. GitHub record 8890468120, `bscj-v2-pilot-kpmprhctt-tegjotsingh08.vercel.app`. Records unchanged. To go back from it: the
> `ikaxlo636` address above.
>
> **The fictional pilot agency was removed from the platform on 27 December 2026, on the owner's explicit yes.** 33 rows: the agency, its login,
> one job (`BSCJ-AWZQC6`), its draft invoice (never numbered), certificate file record and draft, renewal, property, tenancy, landlord, tokens,
> four sent messages, 11 history entries, and the test engineer account. One statement, tried and undone first. Every other row was compared before
> and after and is identical; all 28 security-log entries remain, with the two removed accounts no longer linked. The test PDF is still in
> private storage with nothing pointing to it. There is no agency account now, so agency sign-in is checked with the first real agency.

## What was live before (read 27 December 2026, 22:13 UTC)

| | Live | To release | Branch on this computer | Go back to |
| --- | --- | --- | --- | --- |
| Platform, Vercel `bscj-v2-pilot`, GitHub `v2-compliance-platform` | `0d538d0` | `0e2a3f5badb06278431b2809a296afa20e2de68e` | `work/tenant-arranging` | `bscj-v2-pilot-qspuobplm-tegjotsingh08.vercel.app` |
| Website, Vercel `bscj-gas-website`, GitHub `main` | `27970e0` | `d118d2f8cf3546ec6a8fc4785c678df5735c73e2` | `release/website-login` | `bscj-gas-website-i5q3w9cvf-tegjotsingh08.vercel.app` |

- **`ebca08c` was never deployed.** It is inside the new platform commit, so there is one platform release, not two.
- Later commits on `work/tenant-arranging` change documents only and are not released.
- Database changes: **none**. New paid services: **none**. The printed QR card was checked by the owner on 27 December and opens
  the booking page.

## What changes

- **Login.** One page, `/login`, on the platform. The server reads the account and sends the office to the overview, an engineer to
  their timetable and an agency to its portal. There is no way to open an account from it. The website's bar, phone menu,
  footer and agency pages link to it.
- **Overview.** Coming website bookings that no job stands for are listed under the schedule as "From the website calendar, not
  jobs here". They have no engineer, are not marked done and are in no money figure.
- **Engineer.** "Coming up" lists what is allocated to them after today: time, address and service. The reviewed limits are unchanged.
- **Tenants.** Messages say who asked and that nothing is booked yet. To arrange shows: to check, invitation waiting, invitation
  failed, contacted by hand, no reply, and booked by the tenant (with whether it is in the diary).
- **A lock, new.** Until now an agency's tenant could choose a time on the live platform although it has its own diary. From this
  release no tenant can be invited or choose a time until the platform and website share one diary. Invitations wait; the
  office can still book by phone. Any that are waiting go out when stage C is done, so the list is read first.

## Stage A: platform

| | Who | Step | Go on only if |
| --- | --- | --- | --- |
| 1 | Claude | Read only: GitHub is still `0d538d0`; 23 database changes; nothing waiting to send | Same as recorded |
| 2 | Claude | Move this computer's `v2-compliance-platform` forward to `0e2a3f5`. No merge | It only adds commits |
| 3 | Owner | GitHub Desktop, Current Worktree `bscj-gas-website`, branch `v2-compliance-platform`, **Push origin** | Claude reads `0e2a3f5` on GitHub |
| 4 | Claude | Signed out, look only: `/login` opens; office, engineer and portal pages ask for sign-in; `/arrange-with-tenant` is not found | All true |
| 5 | Owner | Sign in at `https://bscj-v2-pilot.vercel.app/login`. Look at Overview, Website bookings, To arrange, Agencies, Invoices | The website bookings are listed and not shown as jobs |
| 6 | Owner | On the engineer's own phone, they sign in at the same address with their own account | They see a timetable, no prices and no office |

No settings change. Accounts are not changed: there are two engineer accounts, and the owner says which one is in use.

## Stage B: Login on the website

| | Who | Step | Go on only if |
| --- | --- | --- | --- |
| 1 | Owner | Vercel, `bscj-gas-website`, Environment Variables: add `BSCJ_PORTAL_URL` = `https://bscj-v2-pilot.vercel.app`, **Production** only. Do not redeploy | Stage A is accepted |
| 2 | Owner | GitHub Desktop, Current Worktree `bscj-release-login`, **Publish branch**; then a pull request into `main`, **Create a merge commit** | Claude reads `d118d2f`, no conflict |
| 3 | Claude | Look only: every page opens, `/book` and the QR address open directly, prices and times as before, Login goes to the right address, the landlords' second choice is not shown | All true |
| 4 | Owner | On a phone: press Login | Their own overview opens |

People will see `bscj-v2-pilot.vercel.app` in the address bar. A BSCJ address such as `portal.bscj-solutions.com` costs nothing on
the present plan but changes the links in emails, so it is a separate small step for later.

## Stage C: one shared diary

**Not before the 28 December 11:00 visit is finished.** Reason: from here the platform is able to write to the real calendar.

| | Who | Step | Go on only if |
| --- | --- | --- | --- |
| 1 | Claude | Read only: no platform job has a visit to come; no invitation is waiting that should not go; a print of every coming website booking | None waiting |
| 2 | Owner | Google Calendar, the website's calendar, Share: the platform's service account gets **Make changes to events** | |
| 3 | Owner | Vercel, `bscj-v2-pilot`, Production: write down where the old values are kept, then set `GOOGLE_CALENDAR_ID` to the website's calendar (`BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID` already names it); `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to the website's store; `BSCJ_WEBSITE_HOLD_STORE` to that store's host name; `BSCJ_WEBSITE_DAY_PLACES` = `shared-1`. Redeploy | Values are typed by the owner and not sent to Claude |
| 4 | Claude | Look only: the platform and the website offer the same times on every day; every website booking is unchanged | Identical |
| 5 | Owner | To arrange no longer says "Tenants cannot choose a time online yet" | Gone |

From here a booking made on the platform's own pages is real. **No practice bookings on it.** This also opens time-choosing for the
tenants of any agency BSCJ later adds. There are no real agencies now.

## Stage D: one controlled test

`BSCJ_TENANT_REQUESTS=1` is set on the platform for the test and **removed at the end**. The request page is linked from nowhere.
`BOOKING_NOTIFICATION_EMAIL` must hold a BSCJ address. No demonstration agency is added.

1. Owner opens `/arrange-with-tenant` and asks for one £45 certificate at an address of their own. Landlord and tenant are both
   the owner, with two BSCJ email addresses. Expect a reference, no appointment, nothing in the calendar, one email to the office.
2. Owner checks it under To arrange and accepts it. Expect one invitation and one note to the landlord.
3. Owner prepares the WhatsApp message, **sends it only to their own phone**, and marks it contacted.
4. On the phone: a wrong postcode is refused; no price is shown; choose **Wednesday 20 January 2027, 14:00**. While it is held,
   Claude reads the website: 14:00 is gone. Confirm. Expect one calendar entry and one email to each address.
5. The office shows "Appointment confirmed". The link now says it is booked.
6. Owner cancels the job. Expect the entry to go, 14:00 to be offered again on both sites, and every genuine booking unchanged.

At most six emails, all to BSCJ addresses. No payment. The cancelled test job stays in the records.
**Not tested live:** two people taking a day's last place at the same moment. That needs a full day in the real calendar. It is
covered by tests that run both sites' real code together.

## Afterwards, not in this approval

Private landlords (`BSCJ_TENANT_REQUESTS=1` for good and the website's `BSCJ_TENANT_REQUEST_ORIGIN`) wait for: an adviser on when the
contract starts and the 14 days, approval of the tenant privacy page, and somebody to work the list. Until then both stay unset.

## Stop, and go back

**Stop and go back if:** `/book` does not open or a price or time is wrong; a genuine booking moves or disappears; anybody sees an area
that is not theirs; anybody unexpected is messaged; `/arrange-with-tenant` opens outside stage D.

| Stage | How |
| --- | --- |
| D | Remove `BSCJ_TENANT_REQUESTS`, redeploy. Cancel the test job first |
| C | Finish or move any visit booked through the platform, put the five old values back, redeploy, and set the calendar share back to reading only |
| B | Vercel Instant Rollback to the website address above, or remove `BSCJ_PORTAL_URL` and redeploy: Login then explains how access is arranged |
| A | Vercel Instant Rollback to the platform address above. Undo C first |

**While C is on, do not roll the website back past `27970e0`.** That version already shares the daily limit, so B can be undone safely.

## Known limits

- Until stage C, somebody in the office booking a time on the platform must check Website bookings first: the two diaries are separate.
- A tenant can also get in with the reference **and** the property postcode. A reference alone shows nothing, and guessing is limited.
- WhatsApp and text messages are prepared here and sent by hand.

## Checks

On this computer, with made-up people and stand-ins for Google, storage and email. On the exact commits above: platform 2,919 unit tests
and 992 database tests, including those that run both sites' code together, types, lint with no errors, and the production build.
Website: 843 tests, types, lint, build and 18 of 18 journey checks. Seen in a browser at phone width: Login, the overview, the engineer's
timetable, the whole tenant journey, and the locked state. Not checked: the live calendar, store and email on this version, a
real phone, or a screen reader.
