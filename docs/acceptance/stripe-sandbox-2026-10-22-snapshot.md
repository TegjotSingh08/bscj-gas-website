# Stripe sandbox acceptance — database snapshot, 22 October 2026

Disposable database, fictional data, Stripe **test mode** (BSCJ Solutions Ltd sandbox). Taken at 2026-10-22T02:03:21.853Z. Test-mode identifiers only; no keys or secrets.

### Invoices

| number | status | total_pence | paid_via |
| --- | --- | --- | --- |
| BSCJ-001000 | paid | 4500 | stripe |
| BSCJ-001001 | paid | 4500 | stripe |
| BSCJ-001002 | paid | 4500 | stripe |
| BSCJ-001003 | issued | 4500 |  |

### Payments

| number | amount_pence | refunded_pence | applies_to_invoice | payment_intent_id | source_event_id |
| --- | --- | --- | --- | --- | --- |
| BSCJ-001000 | 4500 | 0 | true | pi_3UT9YwHs00eddlWa0GMQ35ws | poll:cs_test_a1vv39hi300bgYKlev393wWmG1UgnrqI0mRBT7Xlv0R8u0uWhO58aSv39i |
| BSCJ-001001 | 4500 | 0 | true | pi_3UT9r4Hs00eddlWa1PqswBqK | evt_1UT9rSHs00eddlWaumh0UMgP |
| BSCJ-001002 | 4500 | 4500 | true | pi_3UT9slHs00eddlWa1EJhOh8B | evt_1UT9smHs00eddlWayVAWCEy1 |
| BSCJ-001002 | 4500 | 0 | true | pi_3UT9uwHs00eddlWa1wzFxocR | evt_1UT9vAHs00eddlWaBJm26iDx |

### Payment attempts

| number | status | checkout_session_id | expires_at | last_error |
| --- | --- | --- | --- | --- |
| BSCJ-001000 | completed | cs_test_a1vv39hi300bgYKlev393wWmG1UgnrqI0mRBT7Xlv0R8u0uWhO58aSv39i | Thu Oct 22 2026 02:06:34 GMT+0100 (British Summer Time) |  |
| BSCJ-001003 | expired | cs_test_a16CqV8Kmj2dSpj5kiSlfeczeMaCnlYAq4GiyDcgf9hJgaayW2xCdDrUjO | Thu Oct 22 2026 02:26:42 GMT+0100 (British Summer Time) |  |
| BSCJ-001001 | completed | cs_test_a1kZwU1HL81NY5PT0uMpbmDtJ2mvbquCQmxxWG6zmJ2PAyeGrVAWFXZD80 | Thu Oct 22 2026 02:27:04 GMT+0100 (British Summer Time) | payment_failed:card_declined |
| BSCJ-001002 | completed | cs_test_a1CemEtAdwUbsY0LaCUm0kCGXNHN1qgybmfQbKsNzoCbGP86gj9CTtrZ2D | Thu Oct 22 2026 02:28:45 GMT+0100 (British Summer Time) |  |
| BSCJ-001002 | expired | cs_test_a1PKytNMLwzFyoYoBMFS5rlFTy729NO1A6FYfNUNpYqgAtwi97dJKr9SL7 | Thu Oct 22 2026 02:30:25 GMT+0100 (British Summer Time) |  |
| BSCJ-001002 | completed | cs_test_a1DuinOLmoWFj6SlaQalOU61YIJHOqobBaaNWXWILitoa1LZQdu8NafGvA | Thu Oct 22 2026 02:30:49 GMT+0100 (British Summer Time) | payment_failed:card_declined |
| BSCJ-001003 | expired | cs_test_a1VY9CUzYgSrxrAwx8DVE9K6KFfpZ9rw8QZlYOYlCyKbJtXZYyABiwJonn | Thu Oct 22 2026 03:28:30 GMT+0100 (British Summer Time) |  |
| BSCJ-001003 | open | cs_test_a1DKi1sykhZrBQ24i8sNjEWxm40cpWK62VLXkK8sldu6vEQKRdVajQy4QD | Thu Oct 22 2026 04:00:36 GMT+0100 (British Summer Time) |  |

### Stored provider events

| event_id | type | state |
| --- | --- | --- |
| evt_1UT9aYHs00eddlWai7hxto3S | checkout.session.completed | processed |
| evt_1UT9oxHs00eddlWatf2IoSXY | checkout.session.expired | processed |
| evt_1UT9rSHs00eddlWaumh0UMgP | checkout.session.completed | processed |
| evt_1UT9smHs00eddlWayVAWCEy1 | checkout.session.completed | processed |
| evt_1UT9twHs00eddlWaTXTmZVz4 | checkout.session.expired | processed |
| evt_1UT9vAHs00eddlWaBJm26iDx | checkout.session.completed | processed |
| evt_1UTAmEHs00eddlWaAjR9Lyjg | checkout.session.expired | processed |
| evt_1UTBIpHs00eddlWaW3eC8TUM | checkout.session.expired | processed |
| evt_3UT9r4Hs00eddlWa19QPYu9J | payment_intent.payment_failed | processed |
| evt_3UT9slHs00eddlWa1RyqCiLm | charge.refunded | processed |
| evt_3UT9uwHs00eddlWa15cSnG9q | payment_intent.payment_failed | processed |

### Billing holds

| subject_type | source | released |
| --- | --- | --- |
| invoice | refund | true |

### Queued receipts (none delivered)

| kind | state | last_error |
| --- | --- | --- |
| invoice-receipt | pending | transport_not_configured |
| invoice-receipt | pending |  |
| invoice-receipt | pending |  |
| invoice-receipt | pending |  |
