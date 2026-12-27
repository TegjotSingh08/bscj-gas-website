# What was checked, 22 and 23 December 2026

Branch `work/marketing-claims-quality`, from `711c498`. Rows without a date were checked on 22 December 2026, before
the wording and booking layout changes of 23 December. All local, on macOS, against a production build
except where noted. No live service was contacted, no slot was selected on a live site and no message was sent.

| Check | Result |
| --- | --- |
| Unit tests, types, lint (23 December 2026) | 801 of 801, clean, clean |
| Production build, B2B on and off | Both succeed |
| Layout and axe (WCAG A and AA rules), 15 pages at 320, 375, 768, 1024, 1279, 1280 and 1440 px (axe at 375 and 1440) | No sideways overflow. One remaining report: the contrast of the orange word in the logo, which WCAG exempts |
| Keyboard | Skip link, menu open, Escape and focus return, visible focus on every stop of three pages |
| Large text, pages (rerun 23 December 2026) | Home, demo request and `/book` at 200%, two methods, 320 to 1280 px: nothing scrolls sideways or is cut off |
| Large text, whole booking (23 December 2026) | Nine steps at 200%, on fixtures: date, time, details, both kinds of validation error, filled in, review, change time, confirmation. Browser text size doubled at 320 and 375 px; text only doubled at 375 and 768 px. Nothing scrolls sideways or is cut off in any of the 36 views, and all four bookings completed |
| Same nine steps at normal size, 320 to 1280 px, with and without the layout changes | No layout difference. The captures differ only in the random booking reference and a one-pixel shift of the fixed bars from the capture itself |
| Booking driver on fixtures (`next dev`) | 18 of 18: hold, book, confirm, duplicate, availability, QR address, trailing slash, every internal link |
| Booking in a real browser on fixtures (`next dev`) | Completes at 375 px from `/book?src=qr` and at 1280 px from the menu; one calendar entry each |
| B2B off | Every B2B page and the agency share image are 404; 7 sitemap addresses |
| B2B on | 14 sitemap addresses; portal, office, engineer, scheduling and account addresses are 404; `/agency-login` is not indexed |
| Speed: 390 px, 1.6 Mbps, 150 ms delay, 4× slower processor, middle of 3 runs, local server | Main content in about 0.73 s on `/`, `/letting-agents`, `/portfolio-management` and `/book`; layout shift 0.033, 0, 0 and 0.094 |

**Booking behaviour is unchanged** from `711c498`: `src/lib/booking`, `src/app/api`, `src/lib/google`, `src/lib/kv`,
`src/lib/email`, `next.config.ts`, `package.json` and the lockfile have no differences. The booking components changed in
styling only. `src/app/book/page.tsx` changed in styling and one line of wording, and `src/lib/business.ts` in the
experience, insurance and certificate delivery values; prices, durations and hours did not change.

**Known limit at 200%:** a long email or address breaks across lines wherever it must. On the home, demo request and
`/book` pages some long words in narrow cards also break without a hyphen when only the text is enlarged. Everything can
still be read. At 320 px with doubled text, two short words on the home page and the phone number split too.

**Not checked:** a screen reader, a physical phone, Safari or Firefox, or anything on Vercel. Automated tools
find only some accessibility problems, so this is not a claim of full compliance.

Before and after: [`evidence/`](evidence/) (home and letting agents, phone and desktop).
