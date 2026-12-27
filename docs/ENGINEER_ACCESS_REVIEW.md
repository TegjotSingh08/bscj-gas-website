# What the engineer's login can see

27 December 2026. **Read only. No account, permission or live record was changed.** The role and totals were read from the
pilot database in read-only transactions, without reading names, emails or addresses. The rest is from the code, and
`test/integration/engineer-reach.test.ts` proves it.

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

## Suggested, not done

- Hide contact details and access notes from the engineer 30 days after a job is finished, keeping the certificate.
  **The 30 days is a proposal.**
- Stop access for the test login.
- Turn on the extra sign-in code, the office login first.
- Remove the old download. The connected certificate form has replaced it.

## What the system cannot show

Whether the website's calendar is shared with the engineer, whether booking emails are forwarded, what is sent by phone or
WhatsApp, and what is kept on a phone, computer or paper. The website bookings are not on the platform, so those details
must be reaching the engineer some other way.
