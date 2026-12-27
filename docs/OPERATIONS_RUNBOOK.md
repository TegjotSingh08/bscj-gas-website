# When something goes wrong

For the person running the office. Each row says where to look, what to do, and what not to do.

## Every working day

1. **Overview:** today's visits, then **Needs attention**, then **To arrange**.
2. **Certificates to review:** open the PDF, compare it with the job, then release it or return it with a reason.
3. **Reconciliation:** it should list nothing. Anything there is a message, calendar entry or certificate that got stuck.

## Problems

| What you see | What it means | Do this | Do not |
| --- | --- | --- | --- |
| **A message could not be sent** | An email was refused, or tried five times | Open the job. Correct the address, then **Try sending it again** under Reconciliation. Ring the person if the visit is close | Press it repeatedly. If it may have arrived, ring first |
| **Diary out of step** | The job is booked but Google Calendar was not updated | Reconciliation, **Run**. If it still fails, check the calendar is shared with the service account | Type the visit into the calendar by hand as well: that makes two |
| **Tenant has no email** | No booking link can be sent | **To arrange:** ring them, record how it went, then book the time on the job page | Tell the agency a link was sent |
| **Tenant cannot be reached** | You have rung and written | Record each call. Ask the agency for better details or another way in | Send the engineer without an agreed way in |
| **Tenant has moved out** | The job belongs to somebody who has left | The agency replaces the tenant on the property, then gives the job to the new one | Overwrite the old tenant's name |
| **A visit must be cancelled** | The office cancels it on the job page | Tick the box to email the tenant, if it is offered, and ring if the visit is soon. For an agency job, **Tell the agency** on the job page shows the email before you send it | Delete the calendar entry by hand |
| **The certificate is wrong, not released yet** | It is still under review | **Return for correction** with a reason. The engineer corrects and signs again | Release it to save time |
| **The certificate is wrong and already released** | The customer may have it | Release a corrected version, and tell the people who have the old one | Delete anything |
| **The invoice is wrong** | An issued invoice cannot be edited | Void it with a reason and issue another. Both numbers are kept | Reuse a number |
| **A payment was recorded by mistake** | | Stop and ask for help before issuing anything else | Void a paid invoice to hide it |
| **An engineer leaves, or loses a phone** | Somebody may still be able to sign in | **Engineers**, open them, **Stop access**. It signs them out everywhere at once. Move their open jobs to somebody else. After a lost phone, let them sign in again once they have a new password. A leaver: also get keys and paperwork back, and written confirmation that customers' details are deleted from their phone, email and messages. Stop any calendar sharing by hand: the platform cannot | Rely on a password reset alone: a leaver still has the email it goes to |
| **An agency user leaves, or loses a phone** | The same | **Agencies**, open the agency, suspend that person | Suspend the whole agency |
| **The office phone or password is lost** | Somebody may reach everything | Use **Forgotten your password?** at once: a new password signs every device out. For a lost sign-in code, see `OPERATIONS_SECURITY.md` | Share accounts |
| **Nobody can sign in** | Usually the code and database do not match after a release | See `PILOT_RECOVERY.md`. Do not take bookings on the pilot until fixed | Reset passwords |
| **The engineer finds more work is needed** | The job stays open, so it cannot be finished or invoiced | On the job, **Further work found**: enter an estimate, ask the agency (or record a private customer's answer), then use **Tell the agency** on that page, or ring. Mark it done or withdraw it to let the job close. Done, approved work goes on the job's draft invoice: check it before issuing | Leave it for weeks. If the work will wait, withdraw it and book it as its own job |
| **A website booking has to move or be cancelled** | It is in the website's calendar, which this office can read but not change | Speak to the customer. Change the entry in the website calendar. Then **Check the website calendar** on the job, and confirm | Change only one of the two |
| **An email to an agency failed** | Nobody knows for certain whether it left | Read why under Reconciliation. Ring them first if it may have arrived, then send it again from there | Look for a second Send button: there is not one, on purpose |
| **Renewals are coming up** | Nothing reminds an agency by itself | **Renewals due, Renewal follow-up**: choose the agency, ring them, and request what they ask for. Write down who asked | Press the button for work nobody asked for: it creates the job **and** sends the tenant a booking link |
| **An agency says a price is wrong** | A job keeps the price it was booked at | **Agencies**, open it, **Prices**. A new price applies to new jobs only | Expect it to change jobs already booked |
| **An agency asks for its records** | It can take them itself | **Renewals, Download records** in its portal, or the two downloads on its page in Agencies | Email certificates one by one |
| **An invoice will not send itself for a job you added from the website calendar** | It is on hold on purpose, in case it was already paid | Check, then release the hold on the job page | Release it without checking |
| **The website shows no times** | Google Calendar or Redis cannot be read | The booking page offers another way to book. Check both services' status | Turn off checks to force a booking |

## What nobody can undo

Sending an email, releasing a certificate, issuing an invoice number, and restoring the database (which loses everything
written since the restore point). Pause before each one.

## If personal details go to the wrong person

Write down what was sent, to whom and when. Ask them to delete it. Tell the owner the same day: some incidents must be
reported to the ICO within 72 hours of finding out, and the owner decides that with advice.
