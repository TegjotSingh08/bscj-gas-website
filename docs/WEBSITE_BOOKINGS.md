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

- **Website bookings**, a page in the office that lists these entries and says which are recorded. It has no buttons.
- `npm run bookings:prepare -- 96 P0` works out the record each named booking would become and lists what a person must
  confirm. Details are shown only as "present" or "none given". It cannot write. In a test, a prepared made-up booking was
  accepted once by the normal recording code, and created no message, invoice, payment or certificate.
- `npm run bookings:plan`, the same comparison printed with names, addresses and references masked.

A booking is matched to a job only by calendar id or reference. The same price, service or date is never a match; the
same postcode and time is raised as a question.

## Bringing them in: a proposal. The step that writes is not built

| Field | Source |
| --- | --- |
| Reference, appointment, service, agreed price, when booked, terms version | Calendar entry |
| Customer, contact details, customer type, access notes, tenant | Calendar entry |
| House, street, town | The entry has one line, so a person confirms the split |
| Whether the visit happened, when it finished, who attended | The owner. Never assumed from the date having passed |
| Certificate, invoice, payment | Left empty. Added later through the normal screens, if there is evidence |

- **One booking at a time**, each shown in full and approved by a person. No "import all".
- **No duplicates:** the reference is worked out from the calendar id and is unique in the database, so a second attempt is refused.
- **Conflicts stop it:** a different price, service or time from a recorded job is shown side by side, not merged.
- **Missing details stay marked as missing.**
- **It sends nothing**, writes nothing to the calendar, and creates no invoice, payment or certificate.
- **Provenance:** the job's history says it came from the website calendar, when, and who approved it.
