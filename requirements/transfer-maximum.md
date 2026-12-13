# Requirement: maximum for one transfer

**Risk Tier:** 1 (moves money)
**Status:** accepted

Next to the daily limit (`requirements/daily-transfer-limit.md`), one transfer has a maximum of its own. It limits what one mistake, or one transfer from a taken-over account, can send at once.

All amounts are whole **cents** (integers), as in the daily limit.

## Rules

| ID | Rule |
|---|---|
| **REQ-TL-7** | One transfer is at most **10,000.00 EUR** (1,000,000 cents), whatever the daily limit. A larger amount is rejected with reason `AMOUNT_TOO_LARGE`. The order of checks is: an invalid amount (REQ-TL-3) first, then this maximum, then the daily limit (REQ-TL-2). |

REQ-TL-14 in `requirements/payment-reference.md` extends this order with the payment reference's checks, between this maximum and the daily limit.

## Examples

| Sent today | Amount | Limit | Decision | Left today |
|---|---|---|---|---|
| 0.00 | 9,999.99 | 20,000.00 | approved | 10,000.01 |
| 0.00 | 10,000.00 | 20,000.00 | approved | 10,000.00 |
| 0.00 | 10,000.01 | 20,000.00 | rejected `AMOUNT_TOO_LARGE` | 20,000.00 |
| 0.00 | 10,000.01 | 5,000.00 | rejected `AMOUNT_TOO_LARGE` | 5,000.00 |

## About the IDs

REQ-TL-6 is not used here on purpose. It is the €2,000.00 rule in pull request 9, the demo, which was closed without merging. An ID is never reused for a different rule, so REQ-TL-6 means only that demo rule, wherever you read it.
