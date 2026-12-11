// Builds card numbers and IBANs while a test runs, so no real-looking value is ever written into a file
// and the payment data scan never finds one in this repo's own tests.

/** Adds the Luhn check digit, the last digit most card numbers have, so the result passes Luhn. */
export const withCheckDigit = (digits: string) => {
  let sum = 0;
  [...digits].reverse().forEach((d, i) => {
    const n = Number(d) * (i % 2 === 0 ? 2 : 1);
    sum += n > 9 ? n - 9 : n;
  });
  return digits + String((10 - (sum % 10)) % 10);
};

/** Changes the last digit, so the number no longer passes its check (Luhn for a card, MOD 97 for an IBAN). */
export const breakCheckDigit = (value: string) => value.slice(0, -1) + String((Number(value.at(-1)) + 1) % 10);

/** Writes a value in groups of four, the way people print card numbers and IBANs. */
export const grouped = (value: string, separator = ' ') => value.match(/.{1,4}/g)!.join(separator);

/**
 * An IBAN for `country` and `bban` (the national account number), with the ISO 13616 check digits worked out
 * the way the standard generates them: 98 minus the remainder mod 97 of the BBAN, country and "00", letters as 10 to 35.
 */
export const ibanOf = (country: string, bban: string) => {
  const digits = [...bban + country + '00'].map((ch) => parseInt(ch, 36)).join('');
  return country + String(98 - Number(BigInt(digits) % 97n)).padStart(2, '0') + bban;
};
