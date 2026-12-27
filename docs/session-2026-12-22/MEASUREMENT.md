# Measuring the site: proposal, nothing added

**Today:** no analytics, no cookies, nothing collected. The buttons already carry names
(`data-analytics-id`), so a tool could be connected without changing the pages.

| Question | Names already in place |
| --- | --- |
| Do people start a booking? | `hero-book`, `sticky-book`, `home-book-certificate`, `header-book-certificate`, `pricing-book*`, `ctaband-book`, `landlords-book`, `contact-book`, `cp12hero-book` |
| Which service? | `service-cp12`, `service-boiler-service`, `service-cp12-boiler-service` |
| Do they finish? | `booking-confirm` |
| Do they give up and call? | `bookflow-call`, `bookflow-whatsapp`, `fallback-*`, `address-outside-*` |
| Do agencies respond? | `header-demo`, `b2b-request-demo`, `b2b-cta-*`, `agents-*`, `demo-*`, `commercial-*` |
| Do they ask for access? | `header-agency-login`, `agency-login-signin` |

**Recommendation:** start with no tool. Count bookings in the calendar, and ask every agency "how did you
find us?". If that is not enough, use a cookieless service that counts visits and button presses only.

**If a tool is added:** never send names, addresses, postcodes, references or anything typed; give printed
cards their own link only when reprinting (`/book?src=qr` already works, but the printed address must stay
exactly as it is); say so on the privacy page; and check whether the tool needs consent before it runs.
Choosing a supplier is the owner's decision.
