// The payment data rules (scripts/payment-data.mjs), called directly, so mutation testing can check them.
// tests/data-scan.test.ts runs the whole scan the way CI does; this file pins down each rule.
// Every card number and IBAN here is built while the test runs (tests/payment-values.ts).
import { describe, expect, it } from 'vitest';
import { findPaymentData } from '../scripts/payment-data.mjs';
import { breakCheckDigit, grouped, ibanOf, withCheckDigit } from './payment-values';

const CARD = withCheckDigit('4' + '0'.repeat(9) + '12345'); // 16 digits, passes Luhn
/** A Luhn-valid number of `length` digits. */
const cardOfLength = (length: number) => withCheckDigit('4' + '1'.repeat(length - 2));
const iban = (text: string) => findPaymentData(text).filter((f) => f.kind === 'IBAN-like string');
const card = (text: string) => findPaymentData(text).filter((f) => f.kind === 'card-like number');

describe('Payment data rules: card numbers are found', () => {
  it.each([
    ['plain', CARD],
    ['in groups of four with spaces', grouped(CARD)],
    ['in groups of four with dashes', grouped(CARD, '-')],
    ['at the shortest card length, 13 digits', cardOfLength(13)],
    ['at the longest card length, 19 digits', cardOfLength(19)],
    ['with a Luhn digit that doubles to more than 9', withCheckDigit('4' + '9'.repeat(14))],
    ['stuck to a label', `pan_${CARD}`],
    ['stuck to letters', `card${CARD}x`],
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
    ['holds a card number inside a longer number', `${CARD}1234`],
    ['ends with a card number inside a longer number', `12345${CARD}`],
    ['is all zeros', '0'.repeat(16)],
    ['is an amount in cents', '499999'],
  ])('ignores a number that %s', (_, value) => {
    expect(card(value)).toEqual([]);
  });
});

// IBAN rules: ISO 13616 check digits (MOD 97) and the length SWIFT's IBAN registry sets for each country.
const IBAN = ibanOf('DE', '1'.repeat(18)); // Germany: 22 characters
const LENGTHS: Array<[string, number]> = [['AT', 20], ['BE', 16], ['DE', 22], ['ES', 24], ['FR', 27], ['GB', 22], ['IT', 27], ['NL', 18]];

describe('Payment data rules: IBANs with valid check digits are found', () => {
  it.each([
    ['plain', IBAN],
    ['in groups of four with spaces', grouped(IBAN)],
    ['in lower case', IBAN.toLowerCase()],
    ['in lower case, in groups of four', grouped(IBAN.toLowerCase())],
    ['in groups of four, followed by a word', `${grouped(IBAN)} today`],
    ['in full groups of four, followed by a four-letter word', `${grouped(ibanOf('BE', '1'.repeat(12)))} also`],
    ['stuck to a label', `iban_${IBAN}`],
    ['from a country outside the length table', ibanOf('NO', '1'.repeat(11))],
    ['at the longest IBAN length, 34 characters', ibanOf('ZZ', '1'.repeat(30))],
    ['stuck to letters before it', `iban${IBAN}`],
    ['stuck to upper-case letters before it', `IBAN${IBAN}`],
    ['in lower case, stuck to letters before it', `iban${IBAN.toLowerCase()}`],
    ['in lower case, stuck to upper-case letters before it', `IBAN${IBAN.toLowerCase()}`],
    ['followed directly by a lower-case letter', `${IBAN}x`],
    ['in lower case, followed directly by an upper-case letter', `${IBAN.toLowerCase()}X`],
    ['in groups of four, followed directly by a lower-case letter', `${grouped(IBAN)}x`],
    ['in full groups of four, followed directly by a lower-case letter', `${grouped(ibanOf('BE', '1'.repeat(12)))}x`],
    ['in groups of four with dots', grouped(IBAN, '.')],
    ['in groups of four with hyphens', grouped(IBAN, '-')],
  ])('finds an IBAN written %s', (_, value) => {
    expect(findPaymentData(`Pay to ${value}.`)).toEqual([{ line: 1, kind: 'IBAN-like string' }]);
  });

  it.each(LENGTHS)('finds an IBAN from %s at its registry length, %i characters', (country, length) => {
    expect(iban(ibanOf(country, '1'.repeat(length - 4)))).toHaveLength(1);
  });

  it('reports an IBAN once, not also its digits as a card, and still finds a card next to it', () => {
    expect(findPaymentData(`${grouped(IBAN)} ${grouped(CARD)}`)).toEqual([
      { line: 1, kind: 'card-like number' },
      { line: 1, kind: 'IBAN-like string' },
    ]);
  });

  it('finds every IBAN on a line', () => {
    expect(iban(`${IBAN} and ${ibanOf('NL', '1'.repeat(14))}`)).toHaveLength(2);
  });
});

describe('Payment data rules: IBAN-shaped strings that are not IBANs are left alone', () => {
  it.each([
    ['has wrong check digits', breakCheckDigit(IBAN)],
    ['has check digits 00, which no IBAN has', `DE00${'X'.repeat(18)}`],
    ['runs on into more letters', `${IBAN}X`],
    ['runs on from digits', `1${IBAN}`],
    ['is shorter than any IBAN, 14 characters', ibanOf('ZZ', '1'.repeat(10))],
    ['is longer than any IBAN, 35 characters', ibanOf('ZZ', '1'.repeat(31))],
  ])('ignores a string that %s', (_, value) => {
    expect(iban(value)).toEqual([]);
  });

  it.each(LENGTHS)('ignores an IBAN from %s one character shorter or longer than %i', (country, length) => {
    expect(iban(ibanOf(country, '1'.repeat(length - 5)))).toEqual([]);
    expect(iban(ibanOf(country, '1'.repeat(length - 3)))).toEqual([]);
  });
});

// Payment providers' documented test values, copied from the provider's docs, not from the scanner.
// Stripe test cards: https://docs.stripe.com/testing#cards
const STRIPE_CARDS = ['4242424242424242', '4000056655665556', '5555555555554444', '378282246310005'];
// Stripe SEPA Direct Debit test IBANs: https://docs.stripe.com/testing?payment-method=sepa-direct-debit#non-card-payments
const STRIPE_IBANS = ['DE89370400440532013000', 'DE62370400440532013001', 'NL39RABO0300065264', 'AT611904300234573201'];

describe('Payment data rules: payment providers\' documented test values are allowed', () => {
  it('builds card numbers and IBANs the way the providers do', () => {
    // Stripe's test values are valid card numbers and IBANs, so they check the builders this suite relies on.
    expect(withCheckDigit(STRIPE_CARDS[0]!.slice(0, -1))).toBe(STRIPE_CARDS[0]);
    expect(ibanOf('DE', STRIPE_IBANS[0]!.slice(4))).toBe(STRIPE_IBANS[0]);
  });

  it.each([
    ...STRIPE_CARDS.flatMap((value) => [value, grouped(value), grouped(value, '-')]),
    ...STRIPE_IBANS.flatMap((value) => [value, grouped(value), value.toLowerCase()]),
  ])('ignores Stripe test value %s', (value) => {
    expect(findPaymentData(`Use ${value} in test mode.`)).toEqual([]);
  });

  it('still finds a real-looking value next to a test value', () => {
    expect(findPaymentData(`${STRIPE_CARDS[0]} ${STRIPE_IBANS[0]} ${CARD}\n${IBAN} ${STRIPE_IBANS[1]}`)).toEqual([
      { line: 1, kind: 'card-like number' },
      { line: 2, kind: 'IBAN-like string' },
    ]);
  });

  // Built at run time from the test values, so this file holds no other value that passes the checks.
  it.each([
    ['after a test IBAN in groups of four', `${grouped(STRIPE_IBANS[0]!)} to ${grouped(ibanOf('NL', '1'.repeat(14)))}`],
    ['after a short IBAN-shaped word', `ES2022 then ${grouped(IBAN)}`],
  ])('still finds an IBAN in groups of four %s', (_, text) => {
    expect(findPaymentData(text)).toEqual([{ line: 1, kind: 'IBAN-like string' }]);
  });

  it.each([
    ['a card number one digit away from a test card', withCheckDigit(STRIPE_CARDS[0]!.slice(0, -2) + '5')],
    ['an IBAN one digit away from a test IBAN', ibanOf('DE', STRIPE_IBANS[0]!.slice(4, -1) + '9')],
  ])('still finds %s', (_, value) => {
    expect(findPaymentData(value)).toHaveLength(1);
  });
});
