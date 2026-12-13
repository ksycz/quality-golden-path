# Requirement: payment reference

**Risk Tier:** 1 (moves money). The reference travels with the transfer to the beneficiary, who uses it to match the payment to an invoice. A reference the SEPA scheme can't carry, or one that is changed or lost on the way, leaves a payment the beneficiary can't reconcile.
**Status:** proposed

The customer can add a payment reference to a transfer, for example an invoice number. In the SEPA Credit Transfer scheme this is the unstructured remittance information (rulebook attribute AT-T009, ISO 20022 element `Ustrd`). The rules below follow the European Payments Council's rulebook and implementation guidelines, quoted under Sources.

## Rules

| ID | Rule |
|---|---|
| **REQ-TL-11** | The reference is optional. A transfer without one, with an empty one (`""`) or with `reference: null` has no reference and is decided as before. SEPA's `Ustrd` is optional and, when sent, 1 to 140 characters, so an empty reference can only be sent as none. On `POST /transfers`, a `reference` that is present but neither text nor `null` (a number, `true`, an object) is rejected with status 400 and the error `reference must be text`, with the API's other input checks: nothing is decided or sent. |
| **REQ-TL-12** | The reference is kept exactly as the customer typed it: it is **not trimmed** and no character is changed. Spaces count, at the start and the end too. The rulebook says remittance data is "forwarded in full and without alteration", so the service does not alter it either. *Decision:* leading and trailing spaces are kept, and a reference of only spaces is allowed (spaces are in the set). A reference is at most **140 characters**; a longer one is rejected with reason `REFERENCE_TOO_LONG`. |
| **REQ-TL-13** | Every character of the reference is one of the EPC's Latin character set: `a`-`z`, `A`-`Z`, `0`-`9`, `/`, `-`, `?`, `:`, `(`, `)`, `.`, `,`, `'`, `+` and space. A reference with any other character (for example `é`, `ü`, `&`, `_`, `*`, `@`, a tab or a line break) is rejected with reason `REFERENCE_INVALID_CHARACTER`. The guidelines' extra slash rules (no `/` at the start or end, no `//`) are for references, identifications and identifiers, not for remittance information, so they don't apply here: the guidelines' own example of remittance information uses `/` between its parts. |
| **REQ-TL-14** | The order of checks is: an invalid amount (REQ-TL-3), then the maximum for one transfer (REQ-TL-7), then the reference's characters (REQ-TL-13), then its length (REQ-TL-12), then the daily limit (REQ-TL-2). Every check of the transfer itself comes before the one check that depends on what was sent today. A rejection for the reference leaves today's limit unchanged (REQ-TL-4). |
| **REQ-TL-15** | An approved transfer keeps its reference, and the `POST /transfers` answer returns it as `reference`, exactly as sent. A transfer without a reference returns `reference: null`. The reference is part of "the same body" for an `Idempotency-Key` (REQ-TL-9): a repeat with the same key, the same customer and amount and a different reference gets the answer REQ-TL-9 gives for a different body, status 422, and nothing is sent. No reference, `""` and `null` are the same reference: none. |

## Examples

Default limit 5,000.00, nothing sent today, amount 100.00 unless the row says otherwise.

| Reference | Decision | Why |
|---|---|---|
| none | approved, `reference: null` | REQ-TL-11 |
| `""` (empty) | approved, `reference: null` | REQ-TL-11 |
| `INV-2026-0042` | approved, `reference: "INV-2026-0042"` | REQ-TL-13, REQ-TL-15 |
| `RF18 5390 0754 7034` | approved, `reference: "RF18 5390 0754 7034"` | spaces are in the set |
| `Invoice 12/2026, order (7) +fee: 'paid'?` | approved | every punctuation mark in the set |
| `/INV/42//` | approved | slash rules don't apply to remittance information (REQ-TL-13) |
| `   ` (three spaces only) | approved, `reference: "   "` | spaces are in the set, nothing is trimmed (REQ-TL-12) |
| `  INV-1  ` (two spaces before and after) | approved, `reference: "  INV-1  "` | not trimmed (REQ-TL-12) |
| 140 × `A` | approved | exactly at the maximum |
| 139 × `A` | approved | one under |
| 141 × `A` | rejected `REFERENCE_TOO_LONG` | one over |
| 139 × `A` + 2 spaces (141 characters) | rejected `REFERENCE_TOO_LONG` | spaces count, not trimmed |
| `Faktura nr 5/Müller` | rejected `REFERENCE_INVALID_CHARACTER` | `ü` is not in the set |
| `INV_42` | rejected `REFERENCE_INVALID_CHARACTER` | `_` |
| `INV&42` | rejected `REFERENCE_INVALID_CHARACTER` | `&` |
| `INV-1` + line break + `INV-2` | rejected `REFERENCE_INVALID_CHARACTER` | line break |
| 141 × `é` | rejected `REFERENCE_INVALID_CHARACTER`, not `REFERENCE_TOO_LONG` | characters are checked before length |
| `INV-1`, amount 0.00 | rejected `INVALID_AMOUNT` | the amount is checked first |
| `INV_1`, amount 10,000.01 | rejected `AMOUNT_TOO_LARGE` | the maximum comes before the reference |
| `INV_1`, amount 5,000.01 | rejected `REFERENCE_INVALID_CHARACTER`, 5,000.00 left | the reference comes before the daily limit |
| 141 × `A`, amount 5,000.01 | rejected `REFERENCE_TOO_LONG`, 5,000.00 left | the reference comes before the daily limit |
| `reference: 42` on `POST /transfers` | 400 `reference must be text` | REQ-TL-11 |
| `reference: null` on `POST /transfers` | approved, `reference: null` | REQ-TL-11 |
| `reference: true` on `POST /transfers` | 400 `reference must be text` | REQ-TL-11 |
| `INV-1`, key `k1`, then `INV-2`, same key, same customer and amount | first approved; the repeat 422, not sent | REQ-TL-15, REQ-TL-9 |

## Out of scope

Structured remittance information (the ISO 11649 creditor reference as a separate field) and the Extended Remittance Information option. Characters beyond the Latin set by bilateral agreement, and converting them (for example `ü` to `u`): the service rejects them instead. Showing the reference on the transfer page.

## Sources

- European Payments Council, *SEPA Credit Transfer Scheme Rulebook 2025, Version 1.2*, EPC125-05, issued 30 September 2026. <https://www.europeanpaymentscouncil.eu/sites/default/files/kb/file/2026-09/EPC125-05%202025%20SCT%20Rulebook%20version%201.2.pdf>
  - Section 2.7, Remittance Data (pages 21 to 22): "to carry unstructured remittance data of up to 140 characters." and "The remittance data supplied by the Originator in the Credit Transfer Instruction must be forwarded in full and without alteration by the Originator PSP and any intermediary institution and CSM to the Beneficiary PSP."
  - Attribute AT-T009 (page 60): "A maximum of 140 characters for unstructured Remittance Information".
- European Payments Council, *SEPA Credit Transfer Scheme Customer-to-PSP Implementation Guidelines 2025, Version 1.0*, EPC132-08, issued 28 November 2024, effective 5 October 2025. <https://www.europeanpaymentscouncil.eu/sites/default/files/kb/file/2025-10/EPC132-08%20SCT%20C2PSP%20IG%202025%20V1.0.pdf>
  - Section 1.4, Character Set (page 9): "PSPs and their customers must be able to support the Latin character set commonly used in international communication, as follows:" followed by `a`-`z`, `A`-`Z`, `0`-`9`, `/ - ? : ( ) . , ' +` and Space; "References, identifications and identifiers must respect the following: Content is restricted to the Latin character set as defined above; Content must not start or end with a '/'; Content must not contain '//'s"; and "there may be bilateral or multilateral agreements to support one or more sets of characters beyond the Latin character set referred to above."
  - Element 2.165, Unstructured (`Ustrd`), page 37: "Only one occurrence of 'Unstructured' is allowed.", type `Max140Text`, "SEPA Length 1 .. 140", occurrence `0..1`. Its usage rule gives an example with parts separated by slashes: "The Shopping Paradise/Boulevard des Marchands 123/…".
