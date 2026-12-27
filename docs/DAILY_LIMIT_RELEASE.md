# Eight a day, held at the moment of confirming

27 December 2026. Branch `work/public-day-limit`, made from the live version (`ea3ccdd`). **Not released.** It is separate from
the marketing candidate and changes nothing in it.

## The gap

The website checked the day's limit, then wrote the booking. Two customers confirming different times in the same moment
could each see seven and make nine.

## What changes

`src/lib/booking/day-places.ts` and `daily-limit.ts`, **the same files, byte for byte, as on the platform**:

- Confirmations for one day take turns.
- Each takes a named place in the shared Upstash store before anything is written to the calendar.
- The count is the calendar as Google reports it, plus any place whose visit the calendar does not show yet. There is no
  running total to drift.
- A refused booking gives its place back. After an unclear answer from Google the place stays for up to five minutes.
- A day that is full says so and asks for another day. Hours, services, prices, notice and holds are unchanged.

**New behaviour:** if the store cannot be reached, bookings carry on, except for a day's last place. The customer is asked
to call or WhatsApp for that one.

## Order of release

1. **This, on the website.** Safe alone. It closes the gap between two website customers only.
2. The platform, still on its own diary.
3. The platform moved to the website's calendar and store, with `BSCJ_WEBSITE_DAY_PLACES=shared-1` **only once the live
   website has this change**.
4. The live acceptance checks, then tenant arranging. Not before.

The limit is protected across both only while both have this change and share one calendar and one store. **Before taking
this change off the website, close tenant arranging and remove that setting on the platform.**

If either copy of the two files changes, change the other. `DAY_PLACES_VERSION` must change with the way a place is stored.
