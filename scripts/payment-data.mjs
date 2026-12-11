// How this repo recognises real-looking payment data: card numbers and IBANs.
// Shared, so every check that looks for payment data finds the same things:
// `npm run check:data` (scripts/data-scan.mjs) today, and the agent guard's write rule next.

// The Luhn checksum that every real card number passes. Random digit strings usually fail it,
// so checking it avoids flagging ordinary long numbers.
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
// fetches, so these were copied from https://www.iban.com/structure ("Data updated on 8 May 2026")
// and match the table at https://en.wikipedia.org/wiki/International_Bank_Account_Number.
// A few common countries only: any other country is still checked, against the 15 to 34 characters
// an IBAN can have, because missing a real IBAN is worse than a rare false alarm.
const IBAN_LENGTH = { AT: 20, BE: 16, DE: 22, ES: 24, FR: 27, GB: 22, IT: 27, NL: 18 };

// ISO 13616 check: move the first four characters to the end, read letters as 10 to 35,
// and the whole number mod 97 must be 1. Worked one character at a time, so it fits in a Number.
const mod97 = (iban) => [...iban.slice(4) + iban.slice(0, 4)].reduce((rest, ch) => (rest * (ch > '9' ? 100 : 10) + parseInt(ch, 36)) % 97, 0);

const isIban = (iban) => {
  const length = IBAN_LENGTH[iban.slice(0, 2)];
  const lengthOk = length ? iban.length === length : iban.length >= 15 && iban.length <= 34;
  return lengthOk && mod97(iban) === 1;
};

/**
 * Every real-looking card number and IBAN in `text`, with its line number (counted from 1),
 * in the order they appear. Each finding's `kind` is 'card-like number' or 'IBAN-like string'.
 */
export function findPaymentData(text) {
  const findings = [];
  text.split('\n').forEach((line, i) => {
    // 13 to 19 digits, optionally separated by spaces or dashes: the shape of a card number.
    for (const m of line.matchAll(/\b(?:\d[ -]?){13,19}\b/g)) {
      const digits = m[0].replace(/\D/g, '');
      if (digits.length >= 13 && luhn(digits) && !/^0+$/.test(digits)) findings.push({ line: i + 1, kind: 'card-like number' });
    }
    // Two letters and two check digits, then letters or digits, written in one piece or in groups of four,
    // in upper or lower case. Where the IBAN ends is found by trying each group: the text after it may be a word.
    for (const m of line.matchAll(/(?<![A-Z0-9])[A-Z]{2}\d{2}[A-Z0-9]*(?: [A-Z0-9]{1,4}(?![A-Z0-9]))*/gi)) {
      const groups = m[0].toUpperCase().split(' ');
      if (groups.some((_, n) => isIban(groups.slice(0, n + 1).join('')))) findings.push({ line: i + 1, kind: 'IBAN-like string' });
    }
  });
  return findings;
}
