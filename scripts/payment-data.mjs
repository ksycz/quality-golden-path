// How this repo recognises real-looking payment data: card numbers and IBANs.
// Shared, so every check that looks for payment data finds the same things:
// `npm run check:data` (scripts/data-scan.mjs) today, and the agent guard's write rule next.

// The Luhn checksum. Almost every card number in use passes it, though a few card schemes don't use it,
// so a card that fails Luhn is missed. Random digit strings usually fail it, so checking it avoids
// flagging ordinary long numbers.
const luhn = (digits) => {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
};

// IBAN length per country, from SWIFT's IBAN registry (ISO 13616). swift.com blocks automated
// fetches, so these were copied from https://www.iban.com/structure ("Data updated on 8 May 2026").
// A few common countries only: any other country is still checked, against the 15 to 34 characters
// an IBAN can have, because missing a real IBAN is worse than a rare false alarm.
const IBAN_LENGTH = { AT: 20, BE: 16, DE: 22, ES: 24, FR: 27, GB: 22, IT: 27, NL: 18 };

// ISO 13616 check: move the first four characters to the end, read letters as 10 to 35,
// and the whole number mod 97 must be 1. Worked one character at a time, so it fits in a Number.
const mod97 = (iban) => [...iban.slice(4) + iban.slice(0, 4)].reduce((rest, ch) => (rest * (ch > '9' ? 100 : 10) + parseInt(ch, 36)) % 97, 0);

const isIban = (iban) => {
  const length = IBAN_LENGTH[iban.slice(0, 2)];
  const lengthOk = length ? iban.length === length : iban.length >= 15; // the caller stops at 34
  return lengthOk && mod97(iban) === 1;
};

// Payment providers' documented test values: they look real but move no money, so they are not flagged.
// Keep this list short, and copy each value exactly from the provider's docs.
// Stripe test cards, "Simulate a payment by card brand": https://docs.stripe.com/testing#cards
// Stripe SEPA Direct Debit test IBANs: https://docs.stripe.com/testing?payment-method=sepa-direct-debit#non-card-payments
const PROVIDER_TEST_VALUES = new Set([
  '4242424242424242', // Stripe: Visa
  '4000056655665556', // Stripe: Visa (debit)
  '5555555555554444', // Stripe: Mastercard
  '378282246310005', // Stripe: American Express
  'DE89370400440532013000', // Stripe: SEPA Direct Debit, Germany, succeeds
  'DE62370400440532013001', // Stripe: SEPA Direct Debit, Germany, fails
  'NL39RABO0300065264', // Stripe: SEPA Direct Debit, Netherlands, succeeds
  'AT611904300234573201', // Stripe: SEPA Direct Debit, Austria, succeeds
]);

/**
 * Every real-looking card number and IBAN in `text`, with its line number (counted from 1),
 * in the order they appear, leaving out payment providers' documented test values. Each finding's `kind` is 'card-like number' or 'IBAN-like string'.
 */
export function findPaymentData(text) {
  const findings = [];
  text.split('\n').forEach((line, i) => {
    // Two letters and two check digits, then letters or digits, written in one piece or in groups of four,
    // in upper or lower case. Where the IBAN ends is found by trying each group: the text after it may be a word.
    // Each IBAN found is blanked out of the line, so its digits aren't read again as a card number.
    // After an IBAN, or after the first word of a shape that isn't one, the search goes on from there,
    // so an IBAN right after a test IBAN or an IBAN-shaped word is still found.
    let ibans = 0;
    let rest = line;
    const shape = /(?<![A-Z0-9])[A-Z]{2}\d{2}[A-Z0-9]*(?: [A-Z0-9]{1,4}(?![A-Z0-9]))*/gi;
    for (let m = shape.exec(line); m; m = shape.exec(line)) {
      const groups = m[0].toUpperCase().split(' ');
      let iban = '';
      let last = -1;
      for (const [n, group] of groups.entries()) {
        iban += group;
        if (iban.length > 34) break; // longer than any IBAN, which has 15 to 34 characters
        if (isIban(iban)) {
          last = n;
          break;
        }
      }
      if (last === -1) {
        shape.lastIndex = m.index + groups[0].length;
        continue;
      }
      if (!PROVIDER_TEST_VALUES.has(iban)) ibans++;
      const length = groups.slice(0, last + 1).join(' ').length;
      rest = rest.slice(0, m.index) + '_'.repeat(length) + rest.slice(m.index + length);
      shape.lastIndex = m.index + length;
    }
    // 13 to 19 digits, optionally separated by spaces or dashes: the shape of a card number.
    // No digit right before or after, so a card stuck to letters (pan_4…) is found, but digits inside a longer number aren't.
    for (const m of rest.matchAll(/(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g)) {
      const digits = m[0].replace(/\D/g, '');
      if (luhn(digits) && !/^0+$/.test(digits) && !PROVIDER_TEST_VALUES.has(digits)) findings.push({ line: i + 1, kind: 'card-like number' });
    }
    for (let n = 0; n < ibans; n++) findings.push({ line: i + 1, kind: 'IBAN-like string' });
  });
  return findings;
}
