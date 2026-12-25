# Website bookings: where they are, and how they could join the dashboard

Checked 24 December 2026 by reading only.

## Where a public booking is kept

The live website (`ea3ccdd`) has no database code. It does **not** write to the dashboard's database.

| Place | What it has | How long |
| --- | --- | --- |
| **Google Calendar entry** | Everything the customer gave, the service, price and time. **The only full record** | Until somebody deletes it |
| Two emails | The customer's confirmation and BSCJ's notification | As the mailbox keeps them |
| Redis | A held time, then a code linking to the calendar entry. No customer details | 30 minutes, then 1 hour |

The booking reference is worked out from the calendar entry's id, so either one finds the other.

## What was found

The calendar holds **7** website bookings, none cancelled: six at £45 and one at £90. The dashboard's live
database holds 1 job, and it is none of them.

| | Reference ends | Appointment | Booked | In a dashboard? |
| --- | --- | --- | --- | --- |
| The £90 booking | 96 | 14 October 2026 | 11 October 2026 | No |
| The newest £45 booking | P0 | 28 December 2026 | 23 December 2026 | No |

**The owner confirmed both on 25 December 2026.** They were checked again that day: both are still in the calendar and
neither is in the pilot's database. The owner said the £90 job is completed. Its finish time, who attended and payment
have not been given, so they are not assumed.

### Dry run, 25 December 2026

| | 96 | P0 |
| --- | --- | --- |
| Details the job record needs | All there | All there |
| Agreed price against the price list | Matches, £90 for 2 appliances | Matches, £45 for 1 appliance |
| Customer type | Landlord, no tenant named | Homeowner |
| Still to confirm | When the visit finished; who attended; whether a tenant or anybody else was involved; the address split | The appointment still stands; the address split |

## What is built (tested here, not deployed)

- **Website bookings**, a page in the office that lists these entries and says which are recorded. The list only reads.
- **Review and add**, a page for one booking that is not recorded. It shows everything the calendar entry gives, asks what
  the calendar cannot know, then asks again before saving. Administrators only. There is no way to add several at once.
- `npm run bookings:prepare -- 96 P0` works out the record each named booking would become and lists what a person must
  confirm. Details are shown only as "present" or "none given". It cannot write.
- `npm run bookings:plan`, the same comparison printed with names, addresses and references masked.

A booking is matched to a job only by calendar id or reference. The same price, service or date is never a match; the
same postcode and time is raised as a question.

## Adding one

| Field | Source |
| --- | --- |
| Reference, appointment, service, agreed price, when booked, terms version | Calendar entry. Cannot be changed on the page |
| Customer, contact details, customer type, access notes, tenant | Calendar entry. Cannot be changed on the page |
| House, street, town, postcode | Suggested from the entry's one line, confirmed or corrected by a person |
| Whether the visit happened, when it finished, who attended | The owner. Nothing is chosen in advance, and a past date is never taken as an answer |
| Certificate, invoice, payment, renewal | Left empty. Added later through the normal screens, if there is evidence |

- **The calendar is read again when you add it.** If the entry has changed since the page was opened, or is cancelled,
  incomplete, already recorded, or at the same postcode and time as another job, it is refused with the reason.
- **No duplicates:** pressing twice, or two people pressing at once, makes one job.
- **All or nothing:** customer, property, job, finish time, engineer, history and billing hold are saved together or not at all.
- **It sends nothing**, writes nothing to the calendar, and creates no invoice, payment, certificate or renewal.
- **Provenance:** the job's history says it came from the website calendar, when the customer booked, and who added it. The
  audit entry holds the reference, the answer about the visit and the engineer's id. No customer details.

### Billing after adding a finished visit

Automatic invoicing, when it is on, invoices and emails any finished job without an invoice. So a visit added as finished
gets a **billing hold** in the same save. The hold shows on the job page. Release it only once you know whether the visit
has been invoiced or paid for: if automatic invoicing was on before the visit finished, releasing it lets the invoice go
out. The hold does not stop you raising an invoice by hand.

A visit added as "Not happened yet" has no hold. When it is later marked done, it is billed like any other website booking.

### Limits

- An engineer cannot be put on a job that is already finished, so "Not recorded here" cannot be filled in later.
- A wrong service, price, time or customer cannot be corrected on the page. A price the price list does not give is refused.
- **If the website uses a separate calendar** (`BSCJ_WEBSITE_BOOKINGS_CALENDAR_ID`), adding a visit still to come does not
  block its time in this office's calendar, and moving or cancelling the job here does not change the website's entry. The
  page says so. Both need doing by hand.
