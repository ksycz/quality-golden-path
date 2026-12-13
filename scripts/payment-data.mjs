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
    // Two letters and two check digits, then letters or digits, written in one piece or in groups of four
    // separated by spaces, dots or hyphens, in upper or lower case.
    // An IBAN may be stuck to letters before it (ibanDE…, IBANDE…), and to a letter after it where the letter case flips (DE…1x).
    // Every extra place a candidate may start or end is another roughly 1 in 97 chance that ordinary text passes MOD 97,
    // so: a candidate starts only after letters alone back to the last non-letter, non-digit (never after a digit, so
    // commit hashes and other hex stay quiet); it ends only right before a character that is not a letter or digit
    // (a separator, punctuation, a quote, a tab or the end of the line), or right before a letter in the other case;
    // and it counts only if MOD 97 and the length rules pass.
    // Known misses: an IBAN followed by a letter in its own case reads as one longer string that runs on into more letters,
    // so it is not flagged, which keeps ordinary words quiet; an IBAN right after a digit; and an IBAN split across two
    // lines, since each line is read on its own.
    // Each IBAN found is blanked out of the line, so its digits aren't read again as a card number.
    // After an IBAN the search goes on from its end; after a shape that isn't one, from the next character,
    // so an IBAN right after a test IBAN, an IBAN-shaped word or letters and digits is still found.
    let ibans = 0;
    let rest = line;
    const shape = /(?<=(?<![A-Za-z0-9])[A-Za-z]*)[A-Za-z]{2}\d{2}[A-Za-z0-9]*(?:[ .-][A-Za-z0-9]{1,4}(?![0-9]))*/g;
    for (let m = shape.exec(line); m; m = shape.exec(line)) {
      const text = m[0];
      const lower = text[0] !== text[0].toUpperCase();
      let iban = '';
      let length = 0;
      for (let k = 0; k < text.length && iban.length < 34; k++) {
        if ('.- '.includes(text[k])) continue;
        iban += text[k].toUpperCase();
        const next = line[m.index + k + 1] ?? ' ';
        const ends = !/[A-Za-z0-9]/.test(next) || (/[a-z]/i.test(next) && (next !== next.toUpperCase()) !== lower);
        if (ends && isIban(iban)) {
          length = k + 1;
          break;
        }
      }
      if (length === 0) {
        shape.lastIndex = m.index + 1;
        continue;
      }
      if (!PROVIDER_TEST_VALUES.has(iban)) ibans++;
      rest = rest.slice(0, m.index) + '_'.repeat(length) + rest.slice(m.index + length);
      shape.lastIndex = m.index + length;
    }
    // Card numbers: a run of digit groups, each separated from the next by one space, dot or dash. People print a card
    // as one group or in groups of four, and short numbers often sit next to it (a date before it, a CVV or an expiry
    // date after it), so every stretch of whole groups holding 13 to 19 digits is tried, from the left, shortest first.
    // No digit right before or after a group, so a card stuck to letters (pan_4…) is found, but digits inside a longer
    // number aren't. A stretch that passes Luhn is one card: it is reported once (unless it is all zeros or a provider's
    // test value) and the search goes on after it, so its own groups aren't read again.
    // Known misses: a card whose groups are split by more than one character (", " or " / "); a card split across two
    // lines; and, about 1 time in 10, a card right after a short number, when the short number and the card's first groups
    // pass Luhn together: that stretch is reported instead, so the line is still flagged, but the card's groups after it
    // are not read again.
    for (const run of rest.matchAll(/(?<!\d)\d+(?:[ .-]\d+)*(?!\d)/g)) {
      const groups = run[0].split(/[ .-]/);
      for (let start = 0; start < groups.length; start++) {
        let digits = '';
        for (let end = start; end < groups.length; end++) {
          digits += groups[end];
          if (digits.length > 19) break;
          if (digits.length < 13 || !luhn(digits) || /^0+$/.test(digits)) continue;
          if (!PROVIDER_TEST_VALUES.has(digits)) findings.push({ line: i + 1, kind: 'card-like number' });
          start = end;
          break;
        }
      }
    }
    for (let n = 0; n < ibans; n++) findings.push({ line: i + 1, kind: 'IBAN-like string' });
  });
  return findings;
}
