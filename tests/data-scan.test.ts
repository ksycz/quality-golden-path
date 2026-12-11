// The payment data scan (scripts/data-scan.mjs): no real-looking card number or IBAN may sit in a tracked file.
// Run against a throwaway repo, as CI runs it.
// The card numbers and IBANs here are built while the test runs (tests/payment-values.ts), never written out
// in this file, so the scan never finds them in this repo's own tests.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { breakCheckDigit, ibanOf, withCheckDigit } from './payment-values';
import { scratchRepo, type ScratchRepo } from './scratch-repo';

const CARD = withCheckDigit('4' + '0'.repeat(9) + '12345'); // 15 digits + check digit = 16, passes Luhn
const SPACED = CARD.match(/.{4}/g)!.join(' '); // 4000 0000 0001 2345-style
const DASHED = CARD.match(/.{4}/g)!.join('-');
const SHORT = withCheckDigit('4' + '0'.repeat(9) + '1'); // 12 digits: too short to be a card
const IBAN = ibanOf('DE', '1'.repeat(18)); // 22 characters with valid check digits, like a German IBAN

let repo: ScratchRepo;
const scan = () => repo.run('data-scan.mjs');
afterEach(() => repo?.cleanUp()); // the workflow tests below make no repo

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

  it.each([
    ['an IBAN', IBAN],
    // Banks print IBANs in lower case too, so a lower-case IBAN is just as real.
    ['an IBAN in lower case', IBAN.toLowerCase()],
  ])('fails on %s, naming the file and line', (_, iban) => {
    repo = scratchRepo({ 'docs/example.md': `Pay to ${iban} today.\n` });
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
    ['an IBAN-shaped string with wrong check digits', breakCheckDigit(IBAN)],
    ['a too-short IBAN shape', IBAN.slice(0, 14)],
    // Documented test values, https://docs.stripe.com/testing#cards and ?payment-method=sepa-direct-debit
    ["Stripe's test Visa card and test German IBAN", 'card 4242 4242 4242 4242, iban DE89 3704 0044 0532 0130 00'],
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

describe('Payment data scan: runs on every pull request, docs-only included', () => {
  // A Markdown file can hold an IBAN as easily as code can, and Stage 1 is skipped for docs-only changes.
  const workflow = readFileSync(new URL('../.github/workflows/quality.yml', import.meta.url), 'utf8');
  /** The text of one job in the workflow, from its key to the next job's. */
  const job = (key: string) => workflow.split(/^ {2}(?=[\w-]+:\s*$)/m).find((text) => text.startsWith(`${key}:`)) ?? '';

  it('runs in Stage 0, the PR checks, which install nothing and run on every PR', () => {
    expect(job('cheap')).toMatch(/^\s+run: node scripts\/data-scan\.mjs$/m);
  });

  it('runs only once: Stage 1 no longer runs it', () => {
    expect(job('fast')).not.toMatch(/check:data|data-scan/);
  });
});
