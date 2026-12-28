# What the engineer's login can see

## The lead engineer, 28 December 2026

The owner asked for one engineer to see almost what the office sees. The account stays an ordinary `engineer`. The office turns
"Lead engineer" on or off for one person on their page in Team, and each change is recorded. Nobody is a lead until then.

| | Any engineer | A lead engineer |
| --- | --- | --- |
| Visits, calendar and job list | Own jobs | Every job |
| Names and phone numbers | Until the work is done, as below | Always |
| Access notes and key details | Until the visit is done | Until the visit is done |
| Gas safety records, drafts and issued PDFs | Own jobs | Every job's place in the queue, and every PDF |
| Bookings from the website not added yet | No | Yes, to read. No price or email address |
| Renewals due | No | Yes, to read |
| Start or finish a visit, write or sign its record | Own jobs | **Own jobs only** |
| Prices, invoices, payments, email addresses | No | **No** |
| Release a certificate, add a website booking, manage accounts | No | **No** |

`src/lib/engineers/lead.ts` is the only place this is decided, and `test/integration/lead-engineer.test.ts` proves the table.

**The record form now starts with the customer's own address** when they have given one, for whoever is assigned, because it is
printed on the record. Before, the engineer typed it.

The rest of this page is the review of 27 December. What it says about any engineer still holds.

**Fixes prepared later on 27 December, not released.** They are described under "Fixed in the candidate". Everything before
that is what the live pilot does today.

27 December 2026. **Read only. No account, permission or live record was changed.** The role and totals were read from the
pilot database in read-only transactions, without reading names, emails or addresses. The rest is from the code, and
`test/integration/engineer-reach.test.ts` proves the candidate's behaviour.

## The accounts

| Login | Role | State | Jobs |
| --- | --- | --- | --- |
| The engineer's | `engineer`, the restricted role. **Not** an administrator | Active, last signed in 7 October 2026 | 1, completed |
| A second one, marked as a test account | `engineer` | **Still active**, last signed in 23 September 2026 | None |

Neither has the extra sign-in code turned on. Nor does the office administrator login, which can see everything.

## Only assigned jobs?

**Yes.** Every engineer screen and download asks the database for jobs assigned to that login. Another engineer's job, an
unassigned job and a made-up address all give "not found". Moving a job to somebody else removes it at once. Office and
agency pages refuse the engineer role.

## What is shown

| Information | Seen? | Needed for the work? |
| --- | --- | --- |
| Address, time, service, reference | Yes, own jobs | Yes |
| Tenant's name and phone | Yes, own jobs. The call button goes once a tenant is marked as moved out | Yes, until the visit is done |
| Customer's name and phone | Yes, own jobs | Usually. For an agency job this is the agency's contact |
| Access note on the property | Yes, own jobs, **also after the job is finished** | Until the visit is done |
| Key holder, key collection and return | Yes, own jobs, also afterwards | Until the keys are back |
| Key-safe place and code | Only while the job is open. Stored encrypted | Yes |
| The gas safety record and its PDF | Yes, own jobs, including the landlord's name and address | Yes |
| Further work needed, and whether it may be done on the visit | Yes, own jobs. A yes or no, never the amount | Yes |
| **Prices, agreed rates, estimates** | **No** | No |
| **Invoices and payments** | **No**, even for own jobs | No |
| **Email addresses of customers and tenants** | **No** | No |
| **Other customers, properties, agencies, jobs** | **No** | No |

## Where it goes further than the work needs

1. **Finished jobs never close.** Names, phone numbers and the access note stay readable for every job ever assigned,
   however old.
2. **Codes typed into the ordinary access note are not protected.** Only the key-safe form is encrypted and hidden when a
   job ends. The website's booking form invites customers to mention key safes, and that goes into the ordinary note.
3. **An old download still works.** A file of the job's details (names, address, phone numbers) for the certificate form was
   downloaded once by an engineer login, on 22 September 2026. The button has since been removed, but the address behind
   it still answers for own jobs. Each download is recorded. The platform cannot delete a file from a device.
4. **Opening a job page is not recorded.** Downloads and opened PDFs are.
5. **The test login is still active.**

## Fixed in the candidate

**The old download is gone.** Its address answers everybody with "removed" and reads nothing. The certificate form inside the
platform is unchanged. The record of the 22 September download stays.

**Details close when the work is done.** Decided by what is left to do, never by a number of days, so no retention period has
been chosen. The rules are in one file, `src/lib/jobs/engineer-visibility.ts`.

| The assigned engineer sees | How to get in | Names and phone numbers | Names on the record form |
| --- | --- | --- | --- |
| Visit not finished, further work included | Yes | Yes | Yes |
| Finished, gas safety record not released yet | No | **Yes, still open** | Yes |
| Finished, boiler service only | No | No | No |
| Record released | No | No | No |
| Released, then a replacement sent back for correction | No | No | Yes, until answered |
| Cancelled | No | No | No |

- **Every service was checked.** CP12, and CP12 with boiler service, have a record. A boiler service alone does not, and
  closes when the visit is finished. A test fails if a new service is added without deciding this.
- **"Not released" covers** not sent in, waiting for the office, and sent back before any release. Contact stays because
  somebody may still have to be rung. Nothing closes it with time.
- **A correction** gives back the names the record prints, on its form only, to whoever is assigned now. No phone number, no
  access note, no key-safe code. The office can only send back a record it has not released, so correcting a
  released one starts when the engineer sends in a replacement. Until then the names on it come from their saved form.
- **Keys** follow whoever collected them. That login sees which keys, where they go back and who to ring, until they are marked
  returned, even if the job was cancelled or given to somebody else. Before, that person lost the return details.
- **A moved-out tenant's phone number** goes when they are marked as moved out.

**The office is told.** A finished job says what the engineer can still see and what would close it. "Finished, record not
released" is a view in the job list, and the overview gives the number. It never says "closed" for these.

They are left out of the database reading, not just off the page. **Nothing is deleted**: the office sees everything, and the
job, address, notes on the work, records and history are untouched.

Still visible afterwards, on purpose: the engineer's own saved and submitted gas safety records, which carry the landlord's
details and any tenant's name written on them.

## For the owner to decide. Nothing has been changed

- Whether the test login should be stopped.
- Turning on the extra sign-in code, the office login first.
- How long records are kept at all: `RETENTION_PROPOSAL.md`.
- Codes typed into the ordinary access note are still stored as plain text. The engineer now loses sight of them when the
  visit ends, but the office does not.
- Whether opening a job page should be recorded. It is not.

## What the system cannot show

Whether the website's calendar is shared with the engineer, whether booking emails are forwarded, what is sent by phone or
WhatsApp, and what is kept on a phone, computer or paper. The website bookings are not on the platform, so those details
must be reaching the engineer some other way.
