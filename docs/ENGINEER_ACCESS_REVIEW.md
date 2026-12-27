# What the engineer's login can see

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

**Details close when the work is done.** Nothing here is a number of days, so no retention period has been chosen:

| | The engineer sees it until |
| --- | --- |
| Access note, access arrangements, opening hours | The visit is finished or cancelled |
| Key holder, collection address, return instructions | The same, or until collected keys are marked returned if later |
| Tenant's and customer's names and phone numbers | The gas safety record is released. If a record is sent back, they show again until it is answered. Jobs with no record: when the visit is finished |
| A moved-out tenant's phone number | They are marked as moved out, now on the day list as well as the job |

They are left out of the database reading, not just off the page. **Nothing is deleted**: the office sees everything, and the
job, address, notes on the work, records and history are untouched.

Still visible afterwards, on purpose: the engineer's own saved and submitted gas safety records, which carry the landlord's
details and any tenant's name written on them.

**To know before releasing it:** a finished job whose record is never released keeps its names and numbers open. The office's
certificate list is where to chase those.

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
