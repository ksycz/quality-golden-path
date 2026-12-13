# Requirement: a repeated transfer is sent once

**Risk Tier:** 1 (moves money)
**Status:** accepted

A customer's app may send the same transfer twice: a retry after a timeout, or a double click. Without a way to spot the repeat, both are sent and the day's limit (`requirements/daily-transfer-limit.md`) is used up twice. The client marks a transfer with an `Idempotency-Key` header on `POST /transfers`, a value it makes up once per transfer, and sends the same key again when it repeats that transfer. The transfer page makes one key per form submission and reuses it while that submission waits for its answer, so a double click on "Send transfer" is sent once; a new submission after the answer gets a new key.

## Rules

| ID | Rule |
|---|---|
| **REQ-TL-9** | A `POST /transfers` with an `Idempotency-Key` is decided at most once per key. A repeat with the same key and the same body is not decided again: it gets the first answer back, and uses none of the limit. The same body means the same customer, compared exactly, and the same amount in cents: `4000` and `4000.00` are the same amount. Text that is not an amount in euros is compared as typed. The same key with a different body is rejected with status 422 and nothing is sent. A request without the header is decided as before; the key is optional. A key is 1 to 100 characters; any other key is rejected with status 400. Only a request that reached a decision (approved or rejected, status 200) keeps its key. A request that fails the API's input checks (a body that is not a JSON object, a customer id outside REQ-TL-10, an amount that is not text) gets status 400 before its key is looked at, whether or not the key was used before: nothing is sent, and a key that already has an answer keeps it. |

The payment reference is part of the body too: see REQ-TL-15 in `requirements/payment-reference.md`.

## Examples

Default limit 5,000.00, nothing sent before the first row. "Body" is the request body, with customer `ana` unless the row says otherwise.

| Request | Key | Body amount | Answer | Left today after |
|---|---|---|---|---|
| first | `k1` | 4,000.00 | 200 approved, left €1,000.00 | 1,000.00 |
| repeat | `k1` | 4,000.00 | the first answer again: 200 approved, left €1,000.00 | 1,000.00 |
| repeat, written `4000` | `k1` | 4,000.00 | the first answer again: 200 approved, left €1,000.00 | 1,000.00 |
| reuse, one cent more | `k1` | 4,000.01 | 422, not sent | 1,000.00 |
| reuse | `k1` | 1.00 | 422, not sent | 1,000.00 |
| repeat after the 422 | `k1` | 4,000.00 | the first answer again: 200 approved, left €1,000.00 | 1,000.00 |
| reuse, customer `Ana` | `k1` | 4,000.00 | 400 (customer id), not sent; `k1` keeps its first answer | 1,000.00 |
| new key | `k2` | 1,000.00 | 200 approved, left €0.00 | 0.00 |
| no key | none | 1,000.00 | 200 rejected `LIMIT_EXCEEDED` | 0.00 |

## Out of scope

How long a key is kept: the demo keeps keys in memory for the life of the server, like the day ledger. Two requests with the same key arriving at the same moment: the demo handles one request at a time.
