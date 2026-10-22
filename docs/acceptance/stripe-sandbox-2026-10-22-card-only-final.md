# Stripe sandbox — final card-only payment check (pmc_1UTBjk…), 22 October 2026

Disposable database, fictional data, Stripe **test mode** (BSCJ Solutions Ltd sandbox). Taken at 2026-10-22T02:37:24.471Z. Test-mode identifiers only; no keys or secrets.

### Invoices

| number | status | total_pence | paid_via |
| --- | --- | --- | --- |
| BSCJ-001000 | paid | 4500 | stripe |

### Payments

| number | amount_pence | refunded_pence | applies_to_invoice | payment_intent_id | source_event_id |
| --- | --- | --- | --- | --- | --- |
| BSCJ-001000 | 4500 | 0 | true | pi_3UTBsDHs00eddlWa1AsNKIcP | evt_1UTBsEHs00eddlWakS7TDiAL |

### Payment attempts

| number | status | checkout_session_id | expires_at | last_error |
| --- | --- | --- | --- | --- |
| BSCJ-001000 | completed | cs_test_a1QBhAJkUm2b3hasjJ5gjFw170WejLB5mai9r0o9UpoMzhaDRIHtfVqI7c | Thu Oct 22 2026 04:36:04 GMT+0100 (British Summer Time) |  |

### Stored provider events

| event_id | type | state |
| --- | --- | --- |
| evt_1UTBsEHs00eddlWakS7TDiAL | checkout.session.completed | processed |

### Billing holds

| subject_type | source | released |
| --- | --- | --- |

### Queued receipts (none delivered)

| kind | state | last_error |
| --- | --- | --- |
| invoice-receipt | pending |  |
