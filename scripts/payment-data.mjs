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
    // Two letters, two check digits, then 11 to 30 letters or digits: the shape of an IBAN.
    if (/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/.test(line)) findings.push({ line: i + 1, kind: 'IBAN-like string' });
  });
  return findings;
}
