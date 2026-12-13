import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decideTransfer } from '../src/transfer-limit';
import { eur } from './money';

// Property-based tests for the payment reference, from requirements/payment-reference.md (status: proposed).
// Each reference is built on one side of a rule, so the answer is known before asking the code.
// Every transfer is €100.00 with nothing sent today, well inside the amount rules and the daily limit,
// so the reference is the only thing that can reject it.

/** The EPC Latin character set, from the requirement (REQ-TL-13). */
const LATIN = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/-?:().,'+ ";

const latinChar = fc.constantFrom(...LATIN);
/** Any reference of `min` to `max` characters, all from the Latin set. */
const latinReference = (min: number, max: number) =>
  fc.array(latinChar, { minLength: min, maxLength: max }).map((chars) => chars.join(''));
/** Any single character outside the Latin set, from the whole of Unicode (no lone surrogates). */
const outsideChar = fc
  .integer({ min: 0, max: 0x10ffff })
  .filter((cp) => (cp < 0xd800 || cp > 0xdfff) && !LATIN.includes(String.fromCodePoint(cp)))
  .map((cp) => String.fromCodePoint(cp));

const decide = (reference: string) => decideTransfer({ sentTodayCents: 0, amountCents: eur(100), reference });

describe('rules that hold for any reference', () => {
  describe('RISK-TL-REFERENCE-CHARS, RISK-TL-REFERENCE-LENGTH · REQ-TL-12, REQ-TL-13: a reference of 1 to 140 Latin characters is accepted', () => {
    it('approves any reference of 1 to 140 characters from the Latin set', () => {
      fc.assert(
        fc.property(latinReference(1, 140), (reference) => {
          expect(decide(reference)).toEqual({ status: 'approved', remainingTodayCents: eur(4900) });
        }),
      );
    });
  });

  describe('RISK-TL-REFERENCE-LENGTH · REQ-TL-12: more than 140 characters is rejected', () => {
    it('rejects any Latin reference of 141 characters or more with REFERENCE_TOO_LONG, the limit unchanged', () => {
      fc.assert(
        fc.property(latinReference(141, 1000), (reference) => {
          expect(decide(reference)).toEqual({ status: 'rejected', reason: 'REFERENCE_TOO_LONG', remainingTodayCents: eur(5000) });
        }),
        { examples: [['A'.repeat(141)]] },
      );
    });
  });

  describe('RISK-TL-REFERENCE-CHARS · REQ-TL-13, REQ-TL-14: one character outside the Latin set rejects the reference, whatever its length', () => {
    it('rejects any reference with a character outside the set with REFERENCE_INVALID_CHARACTER, before its length is checked', () => {
      fc.assert(
        fc.property(latinReference(0, 200), outsideChar, fc.nat(), (latin, bad, at) => {
          const position = at % (latin.length + 1);
          const reference = latin.slice(0, position) + bad + latin.slice(position);

          expect(decide(reference)).toEqual({ status: 'rejected', reason: 'REFERENCE_INVALID_CHARACTER', remainingTodayCents: eur(5000) });
        }),
      );
    });
  });
});
