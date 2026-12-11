// The payment data rules (scripts/payment-data.mjs), called directly, so mutation testing can check them.
// tests/data-scan.test.ts runs the whole scan the way CI does; this file pins down each rule.
// Every card number and IBAN here is built while the test runs (tests/payment-values.ts).
import { describe, expect, it } from 'vitest';
import { findPaymentData } from '../scripts/payment-data.mjs';
import { breakCheckDigit, grouped, withCheckDigit } from './payment-values';

const CARD = withCheckDigit('4' + '0'.repeat(9) + '12345'); // 16 digits, passes Luhn
/** A Luhn-valid number of `length` digits. */
const cardOfLength = (length: number) => withCheckDigit('4' + '1'.repeat(length - 2));
const card = (text: string) => findPaymentData(text).filter((f) => f.kind === 'card-like number');

describe('Payment data rules: card numbers are found', () => {
  it.each([
    ['plain', CARD],
    ['in groups of four with spaces', grouped(CARD)],
    ['in groups of four with dashes', grouped(CARD, '-')],
    ['at the shortest card length, 13 digits', cardOfLength(13)],
    ['at the longest card length, 19 digits', cardOfLength(19)],
    ['with a Luhn digit that doubles to more than 9', withCheckDigit('4' + '9'.repeat(14))],
  ])('finds a Luhn-valid card number written %s', (_, value) => {
    expect(findPaymentData(`const card = '${value}';`)).toEqual([{ line: 1, kind: 'card-like number' }]);
  });

  it('gives each finding its line number, counted from 1, in order', () => {
    expect(findPaymentData(`a\n${CARD}\nb\n${grouped(CARD)}`)).toEqual([
      { line: 2, kind: 'card-like number' },
      { line: 4, kind: 'card-like number' },
    ]);
  });
});

describe('Payment data rules: numbers that are not card numbers are left alone', () => {
  it.each([
    ['fails Luhn', breakCheckDigit(CARD)],
    ['is one digit too short, 12 digits', cardOfLength(12)],
    ['is one digit too long, 20 digits', cardOfLength(20)],
    ['is all zeros', '0'.repeat(16)],
    ['is an amount in cents', '499999'],
  ])('ignores a number that %s', (_, value) => {
    expect(card(value)).toEqual([]);
  });
});
