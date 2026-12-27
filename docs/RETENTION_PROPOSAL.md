# Keeping and clearing records on the platform: proposal

27 December 2026. **Waiting for the owner's approval. Nothing is deleted automatically, and nothing here switches that
on.** The full table, with reasons, is in `docs/session-2026-12-27/WORDING_FOR_APPROVAL.md` on `work/public-booking`.

| Information on the platform | Proposal | Line in the report |
| --- | --- | --- |
| Key-safe code and instructions | Remove when the job ends. Today the engineer stops seeing them then, but they stay stored | Key-safe details on finished jobs |
| Key holders, access arrangement | Review 12 months after the job | Key holders and access arrangements |
| Tenant's name, phone, email | Review 12 months after they leave, or after the job for the copy kept on it | Two lines |
| Landlord requests that never became a visit | Review 12 months after closing | One line |
| Booking links | Stop working by themselves. Review the record 12 months later | One line |
| Certificates | Keep, at least 2 years **[adviser]** | Kept |
| Invoices, payments, refunds | Keep, 6 years from the financial year end **[accountant]** | Kept |
| Complaints, failed access, who did what | Keep until settled, then 6 years **[adviser]** | Kept |

A review is a person deciding. It waits while an invoice is unpaid or there is a complaint, a claim or unfinished work.
**A renewal is a new job with its own certificate and invoice. It never replaces or removes the last one.**

## The report

`npm run retention:report` prints totals only: no names, addresses or numbers. It runs in read-only transactions, so the
database would refuse a change. It has been run on test data only, **not** on the pilot database.

It does not see copies kept elsewhere: calendar entries, email, WhatsApp, or the subcontractor's own records.
