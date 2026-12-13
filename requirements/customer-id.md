# Requirement: customer id

**Risk Tier:** 1 (moves money)
**Status:** accepted

The transfer page API (`POST /transfers` and `GET /transfers/today`) takes the customer from the request. The customer id decides whose daily limit a transfer uses and whose total is read, so an id that is not clearly one customer is refused before anything is decided.

## Rules

| ID | Rule |
|---|---|
| **REQ-TL-10** | A customer id is 1 to 40 characters, each a lowercase letter `a` to `z`, a digit or a dash. A request with any other id, or none, is rejected with status 400 and the error `customer must be 1 to 40 lowercase letters, digits or dashes`: no transfer is decided or sent, and no total is read. |

## Examples

| Customer id | Answer |
|---|---|
| none | 400 |
| `` (empty) | 400 |
| `a` (1 character) | accepted |
| `ana` | accepted |
| `ana-2` (a digit and a dash) | accepted |
| 40 × `a` | accepted |
| 41 × `a` | 400 |
| `Ana` | 400 (capital letter) |
| `a b` | 400 (space) |

## Out of scope

Who the customer is. The demo has no authentication, so anyone can send as any customer id (see the README). A real service takes the customer from the signed-in session, not from the request.
