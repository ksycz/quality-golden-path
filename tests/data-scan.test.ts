// The payment data scan (scripts/data-scan.mjs): no real-looking card number or IBAN may sit in a tracked file.
// Run against a throwaway repo, as CI runs it.
// The card numbers and IBANs here are built while the test runs, never written out in this file,
// so the scan never finds them in this repo's own tests.
import { afterEach, describe, expect, it } from 'vitest';
import { scratchRepo, type ScratchRepo } from './scratch-repo';

/** Adds the Luhn check digit, the last digit every real card number has, so the result passes Luhn. */
const withCheckDigit = (digits: string) => {
  let sum = 0;
  [...digits].reverse().forEach((d, i) => {
    const n = Number(d) * (i % 2 === 0 ? 2 : 1);
    sum += n > 9 ? n - 9 : n;
  });
  return digits + String((10 - (sum % 10)) % 10);
};
/** Changes the last digit, so the number no longer passes Luhn. */
const breakCheckDigit = (card: string) => card.slice(0, -1) + String((Number(card.at(-1)) + 1) % 10);

const CARD = withCheckDigit('4' + '0'.repeat(9) + '12345'); // 15 digits + check digit = 16, passes Luhn
const SPACED = CARD.match(/.{4}/g)!.join(' '); // 4000 0000 0001 2345-style
const DASHED = CARD.match(/.{4}/g)!.join('-');
const SHORT = withCheckDigit('4' + '0'.repeat(9) + '1'); // 12 digits: too short to be a card
const IBAN = ['DE', '00', 'X'.repeat(18)].join(''); // two letters, two digits, 18 letters

let repo: ScratchRepo;
const scan = () => repo.run('data-scan.mjs');
afterEach(() => repo.cleanUp());

describe('Payment data scan: real-looking payment data fails', () => {
  it.each([
    ['a card number', CARD],
    ['a card number written with spaces', SPACED],
    ['a card number written with dashes', DASHED],
  ])('fails on %s, naming the file and line', (_, card) => {
    repo = scratchRepo({ 'tests/fixture.ts': `const amount = 100;\nconst card = '${card}';\n` });
    const result = scan();
    expect(result.code).toBe(1);
    expect(result.output).toContain('tests/fixture.ts:2 card-like number');
  });

  it('fails on an IBAN, naming the file and line', () => {
    repo = scratchRepo({ 'docs/example.md': `Pay to ${IBAN} today.\n` });
    const result = scan();
    expect(result.code).toBe(1);
    expect(result.output).toContain('docs/example.md:1 IBAN-like string');
  });

  it('lists every finding, not just the first', () => {
    repo = scratchRepo({ 'a.txt': `${CARD}\n`, 'b.txt': `x\n${IBAN}\n` });
    const result = scan();
    expect(result.output).toContain('a.txt:1 card-like number');
    expect(result.output).toContain('b.txt:2 IBAN-like string');
  });

  it('scans changes to tracked files, not only what is on main', () => {
    repo = scratchRepo({ 'notes.md': 'nothing here\n' });
    repo.change({ 'notes.md': `card ${CARD}\n` });
    expect(scan().code).toBe(1);
  });
});

describe('Payment data scan: ordinary numbers and text pass', () => {
  it.each([
    ['amounts in cents', 'const limit = 500_000; const sent = 499999;'],
    ['a 16-digit number that fails Luhn', breakCheckDigit(CARD)],
    ['a number too short to be a card, even if it passes Luhn', SHORT],
    ['all zeros', '0'.repeat(16)],
    ['an IBAN-shaped string in lower case', IBAN.toLowerCase()],
    ['a too-short IBAN shape', IBAN.slice(0, 14)],
  ])('passes %s', (_, text) => {
    repo = scratchRepo({ 'src/values.ts': `${text}\n` });
    expect(scan()).toMatchObject({ code: 0, output: expect.stringContaining('No real-looking payment data') });
  });

  it('skips package-lock.json, which is full of long hashes', () => {
    repo = scratchRepo({ 'package-lock.json': `{ "x": "${CARD}" }\n` });
    expect(scan().code).toBe(0);
  });

  it('skips binary files', () => {
    repo = scratchRepo({ 'logo.bin': `\u0000${CARD}` });
    expect(scan().code).toBe(0);
  });
});
