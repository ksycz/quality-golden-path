// Example-based tests for the payment reference.
// Every expected value comes from requirements/payment-reference.md (status: proposed), never from running the code.
// Default limit 5,000.00 and nothing sent today unless a test says otherwise; amounts in euros via eur().
import { describe, expect, it } from 'vitest';
import { decideTransfer } from '../src/transfer-limit';
import { eur } from './money';

/** A transfer of €100.00 with nothing sent today and the given reference. */
const withReference = (reference: string | undefined) =>
  decideTransfer({ sentTodayCents: 0, amountCents: eur(100), reference });

const answer = (decision: ReturnType<typeof decideTransfer>) =>
  decision.status === 'approved' ? 'approved' : decision.reason;

describe('REQ-TL-11: the reference is optional', () => {
  it('approves a transfer with no reference', () => {
    expect(withReference(undefined)).toEqual({ status: 'approved', remainingTodayCents: eur(4900) });
  });

  it('approves a transfer with an empty reference, as if it had none', () => {
    expect(withReference('')).toEqual({ status: 'approved', remainingTodayCents: eur(4900) });
  });
});

describe('RISK-TL-REFERENCE-LENGTH · REQ-TL-12: a reference is at most 140 characters, spaces counted, not trimmed', () => {
  it('approves exactly 140 characters', () => {
    expect(answer(withReference('A'.repeat(140)))).toBe('approved');
  });

  it('approves 139 characters, one under', () => {
    expect(answer(withReference('A'.repeat(139)))).toBe('approved');
  });

  it('rejects 141 characters, one over, with REFERENCE_TOO_LONG and the limit unchanged', () => {
    expect(withReference('A'.repeat(141))).toEqual({ status: 'rejected', reason: 'REFERENCE_TOO_LONG', remainingTodayCents: eur(5000) });
  });

  it('rejects 139 letters and 2 trailing spaces: spaces count, they are not trimmed away', () => {
    expect(withReference(`${'A'.repeat(139)}  `)).toEqual({ status: 'rejected', reason: 'REFERENCE_TOO_LONG', remainingTodayCents: eur(5000) });
  });

  it('rejects 2 leading spaces and 139 letters', () => {
    expect(answer(withReference(`  ${'A'.repeat(139)}`))).toBe('REFERENCE_TOO_LONG');
  });

  it('approves a reference with spaces before and after it', () => {
    expect(answer(withReference('  INV-1  '))).toBe('approved');
  });
});

describe('RISK-TL-REFERENCE-CHARS · REQ-TL-13: every character is in the EPC Latin set', () => {
  it.each`
    case                                | reference
    ${'an invoice number'}              | ${'INV-2026-0042'}
    ${'a creditor reference, spaced'}   | ${'RF18 5390 0754 7034'}
    ${'every punctuation mark'}         | ${"Invoice 12/2026, order (7) +fee: 'paid'?"}
    ${'slashes at the ends and doubled'} | ${'/INV/42//'}
    ${'the whole set'}                  | ${"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/-?:().,'+ "}
    ${'one space'}                      | ${' '}
  `('approves $case', ({ reference }) => {
    expect(answer(withReference(reference))).toBe('approved');
  });

  it.each`
    case                     | reference
    ${'ü'}                   | ${'Faktura nr 5/Müller'}
    ${'é'}                   | ${'Café 42'}
    ${'underscore'}          | ${'INV_42'}
    ${'ampersand'}           | ${'INV&42'}
    ${'asterisk'}            | ${'INV*42'}
    ${'at sign'}             | ${'INV@42'}
    ${'line break'}          | ${'INV-1\nINV-2'}
    ${'tab'}                 | ${'INV-1\tINV-2'}
    ${'emoji'}               | ${'INV-1 😀'}
    ${'double quote'}        | ${'"INV-1"'}
    ${'euro sign'}           | ${'INV-1 €'}
  `('rejects a reference with $case, with REFERENCE_INVALID_CHARACTER and the limit unchanged', ({ reference }) => {
    expect(withReference(reference)).toEqual({ status: 'rejected', reason: 'REFERENCE_INVALID_CHARACTER', remainingTodayCents: eur(5000) });
  });
});

describe('RISK-TL-REFERENCE-CHARS, RISK-TL-REFERENCE-LENGTH, RISK-TL-INVALID, RISK-TL-MAX · REQ-TL-14: the order of checks', () => {
  // The rows of the requirement's examples table about the order, in its order, with the references written out.
  // The INVALID_AMOUNT row also has an invalid reference, so a reference check placed before the amount check fails it.
  it.each`
    case                                     | reference          | amountCents      | result                           | leftToday
    ${'141 × é: characters before length'}   | ${'é'.repeat(141)} | ${eur(100)}      | ${'REFERENCE_INVALID_CHARACTER'} | ${5000}
    ${'INV-1, amount 0.00'}                  | ${'INV-1'}         | ${0}             | ${'INVALID_AMOUNT'}              | ${5000}
    ${'INV_1, amount 0.00 (from the rule)'}  | ${'INV_1'}         | ${0}             | ${'INVALID_AMOUNT'}              | ${5000}
    ${'INV_1, amount 10,000.01'}             | ${'INV_1'}         | ${eur(10000.01)} | ${'AMOUNT_TOO_LARGE'}            | ${5000}
    ${'INV_1, amount 5,000.01'}              | ${'INV_1'}         | ${eur(5000.01)}  | ${'REFERENCE_INVALID_CHARACTER'} | ${5000}
    ${'141 × A, amount 5,000.01'}            | ${'A'.repeat(141)} | ${eur(5000.01)}  | ${'REFERENCE_TOO_LONG'}          | ${5000}
  `('$case → $result, €$leftToday left', ({ reference, amountCents, result, leftToday }) => {
    const decision = decideTransfer({ sentTodayCents: 0, amountCents, reference });

    expect(answer(decision)).toBe(result);
    expect(decision.remainingTodayCents).toBe(eur(leftToday));
  });
});
