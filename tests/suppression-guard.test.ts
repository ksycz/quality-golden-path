// The suppression guard (scripts/suppression-guard.mjs): a PR may not add a comment that switches a check
// off (lint, types, mutation testing) unless the description records why and who approved it; the
// approval itself is a code owner's review on GitHub. Run against a throwaway repo, as CI runs it.
import { afterEach, describe, expect, it } from 'vitest';
import { scratchRepo, type ScratchRepo } from './scratch-repo';

const MAIN = {
  'src/limit.ts': `export function decide(amount: number) {
  // eslint-disable-next-line no-console
  console.log(amount);
  return amount <= 5000 ? 'approved' : 'rejected';
}
`,
  'README.md': '# Readme\n',
};
const APPROVED = 'Suppression added: src/limit.ts: a generated file the linter cannot parse, approved by Katarzyna';

let repo: ScratchRepo;
const guard = (prBody?: string) => repo.run('suppression-guard.mjs', prBody);
afterEach(() => repo.cleanUp());

/** main's src/limit.ts with `line` added just before the return. */
const withLine = (line: string) => MAIN['src/limit.ts'].replace('  return', `${line}\n  return`);

describe('suppression guard: catches each kind of suppression comment', () => {
  it.each`
    kind                               | line
    ${'eslint-disable-next-line'}      | ${'  // eslint-disable-next-line @typescript-eslint/no-explicit-any'}
    ${'eslint-disable-line'}           | ${'  const x: any = 1; // eslint-disable-line'}
    ${'eslint-disable block'}          | ${'  /* eslint-disable */'}
    ${'biome-ignore'}                  | ${'  // biome-ignore lint/suspicious/noExplicitAny: legacy'}
    ${'@ts-ignore'}                    | ${'  // @ts-ignore'}
    ${'@ts-expect-error'}              | ${'  // @ts-expect-error wrong type on purpose'}
    ${'@ts-ignore in a JSDoc comment'} | ${'  /** @ts-ignore */'}
    ${'Stryker disable'}               | ${'  // Stryker disable next-line all'}
  `('fails when a PR adds $kind', ({ line }) => {
    repo = scratchRepo(MAIN);
    repo.change({ 'src/limit.ts': withLine(line) });
    const result = guard('');
    expect(result.code).toBe(1);
    expect(result.output).toContain('src/limit.ts:4');
  });

  it('fails on a suppression in a new file', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'scripts/new.mjs': '// @ts-ignore\nexport const x = 1;\n' });
    const result = guard('');
    expect(result.code).toBe(1);
    expect(result.output).toContain('scripts/new.mjs:1 @ts-ignore');
  });

  it('fails when a second copy of an existing suppression is added', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'src/limit.ts': withLine('  // eslint-disable-next-line no-console') });
    const result = guard('');
    expect(result.code).toBe(1);
    expect(result.output).toContain('src/limit.ts:4 eslint-disable-next-line no-console');
  });

  it('fails when an existing suppression is widened to the whole file', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'src/limit.ts': MAIN['src/limit.ts'].replace('// eslint-disable-next-line no-console', '/* eslint-disable */') });
    const result = guard('');
    expect(result.code).toBe(1);
    expect(result.output).toContain('src/limit.ts:2 eslint-disable');
  });
});

describe('suppression guard: leaves the rest alone', () => {
  it('passes when no suppression is added', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'src/limit.ts': withLine('  // a plain comment') });
    const result = guard('');
    expect(result.code).toBe(0);
    expect(result.output).toContain('no suppression comments added');
  });

  it('passes when a suppression already on main is unchanged or moved', () => {
    repo = scratchRepo(MAIN);
    repo.change({
      'src/limit.ts': `export function decide(amount: number) {
  if (amount < 0) return 'rejected';
  // eslint-disable-next-line no-console
  console.log(amount);
  return amount <= 5000 ? 'approved' : 'rejected';
}
`,
    });
    expect(guard('')).toMatchObject({ code: 0 });
  });

  it('passes when a file with a suppression is renamed', () => {
    repo = scratchRepo(MAIN);
    repo.remove('src/limit.ts');
    repo.change({ 'src/limits.ts': MAIN['src/limit.ts'] });
    expect(guard('')).toMatchObject({ code: 0 });
  });

  it('passes when a suppression is removed', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'src/limit.ts': MAIN['src/limit.ts'].replace('  // eslint-disable-next-line no-console\n', '') });
    expect(guard('')).toMatchObject({ code: 0 });
  });

  it.each`
    where                                 | file              | text
    ${'a string'}                         | ${'src/limit.ts'} | ${withLine("  const hint = '// eslint-disable-next-line';")}
    ${'a template'}                       | ${'src/limit.ts'} | ${withLine('  const hint = `/* @ts-ignore */`;')}
    ${'a regex'}                          | ${'src/limit.ts'} | ${withLine('  const re = /\\/\\/ @ts-expect-error/;')}
    ${'a comment that mentions the word'} | ${'src/limit.ts'} | ${withLine('  // never add @ts-ignore or eslint-disable here')}
    ${'a Markdown file'}                  | ${'README.md'}    | ${'# Readme\n\n// @ts-ignore and `// Stryker disable` are suppression comments.\n'}
  `('passes when the words are only in $where', ({ file, text }) => {
    repo = scratchRepo(MAIN);
    repo.change({ [file]: text });
    expect(guard('')).toMatchObject({ code: 0 });
  });
});

describe('suppression guard: approval in the PR description', () => {
  it('warns, and passes, when the description has an approval line', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'src/limit.ts': withLine('  // @ts-ignore') });
    const result = guard(`## What and why\n\n${APPROVED}\n`);
    expect(result.code).toBe(79);
    expect(result.output).toContain('a generated file the linter cannot parse, approved by Katarzyna');
  });

  // The line names what is switched off, then why: "Suppression added: <what>: <why>, approved by <name>".
  it.each`
    case                                | line
    ${'no reason'}                      | ${'Suppression added: src/limit.ts, approved by ksycz'}
    ${'an empty reason'}                | ${'Suppression added: src/limit.ts:, approved by ksycz'}
    ${'a reason of whitespace only'}    | ${'Suppression added: src/limit.ts:   , approved by ksycz'}
    ${'a reason of punctuation only'}   | ${'Suppression added: src/limit.ts: - , approved by ksycz'}
    ${'a reason but nothing named'}     | ${'Suppression added: : a generated file, approved by ksycz'}
  `('fails when the approval line has $case', ({ line }) => {
    repo = scratchRepo(MAIN);
    repo.change({ 'src/limit.ts': withLine('  // @ts-ignore') });
    const result = guard(`## What and why\n\n${line}\n`);
    expect(result.code).toBe(1);
    expect(result.output).toContain('Suppression added: <what>: <why>, approved by <name>');
  });

  it('passes with a reason that has commas and a path with a line number', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'src/limit.ts': withLine('  // @ts-ignore') });
    const result = guard('Suppression added: src/limit.ts:4: the type is wrong upstream, fixed in v2, approved by ksycz');
    expect(result.code).toBe(79);
    expect(result.output).toContain('the type is wrong upstream, fixed in v2');
  });

  it('fails when the approval line names no approver', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'src/limit.ts': withLine('  // @ts-ignore') });
    const result = guard('Suppression added: a generated file');
    expect(result.code).toBe(1);
    expect(result.output).toContain('Suppression comments added');
  });

  it('only warns locally, where there is no description yet', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'src/limit.ts': withLine('  // @ts-ignore') });
    const result = guard();
    expect(result.code).toBe(79);
    expect(result.output).toContain('Suppression added: <what>: <why>, approved by <name>');
  });
});

// In CI the named approver must be a code owner with an APPROVED review on the PR, as for the test guard
// (unit tests: review-approval.test.ts). The guard runs from a copy of scripts/ beside its own
// .github/CODEOWNERS, as CI runs the base branch's copy. GitHub's answer is stood in for by a data: URL; "#" drops the path.
describe('suppression guard: in CI, the approver named in the line has approved on GitHub', () => {
  const answering = (reviews: unknown[]) => `data:application/json,${encodeURIComponent(JSON.stringify(reviews))}#`;
  const ci = (reviews: unknown[]) => ({
    GITHUB_ACTIONS: 'true', GITHUB_TOKEN: 'synthetic-token', GITHUB_REPOSITORY: 'owner/repo', PR_NUMBER: '7', GITHUB_API_URL: answering(reviews),
  });
  const LINE = 'Suppression added: src/limit.ts: a generated file the linter cannot parse, approved by qa-lead';
  const suppressed = (codeowners: string | null = '/src/ @qa-lead\n') => {
    repo = scratchRepo(MAIN, { codeowners });
    repo.change({ 'src/limit.ts': withLine('  // @ts-ignore') });
  };

  it('passes with a warning when the named login approved', () => {
    suppressed();
    const result = repo.run('suppression-guard.mjs', LINE, ci([{ user: { login: 'qa-lead' }, state: 'APPROVED' }]));
    expect(result.code).toBe(79);
    expect(result.output).toContain('qa-lead approved this PR on GitHub');
  });

  it('fails when only someone else approved', () => {
    suppressed();
    const result = repo.run('suppression-guard.mjs', LINE, ci([{ user: { login: 'someone-else' }, state: 'APPROVED' }]));
    expect(result.code).toBe(1);
    expect(result.output).toContain('qa-lead has no approving review on this PR');
  });

  it('fails when the login that approved is not a code owner', () => {
    suppressed('/src/ @someone-else\n');
    const result = repo.run('suppression-guard.mjs', LINE, ci([{ user: { login: 'qa-lead' }, state: 'APPROVED' }]));
    expect(result.code).toBe(1);
    expect(result.output).toContain('qa-lead is not a code owner');
  });

  it('fails when CI has no token or PR number to read the reviews', () => {
    suppressed();
    const result = repo.run('suppression-guard.mjs', LINE, { GITHUB_ACTIONS: 'true' });
    expect(result.code).toBe(1);
    expect(result.output).toContain("can't read the PR's reviews");
  });

  it('on a laptop, names the approver without checking it, and says so', () => {
    suppressed();
    const result = guard(LINE);
    expect(result.code).toBe(79);
    expect(result.output).toContain('not checked against GitHub reviews here');
  });
});
