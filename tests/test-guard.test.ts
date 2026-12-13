// The test guard (scripts/test-guard.mjs): a PR may not remove tests or assertions, or skip a test,
// unless the description records why and who approved it; the approval itself is a code owner's review
// on GitHub. Run against a throwaway repo, as CI runs it.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { scratchRepo, type ScratchRepo } from './scratch-repo';

const MAIN = {
  'tests/limit.test.ts': `
it('approves exactly at the limit', () => {
  expect(decide(5000)).toBe('approved');
});
it('rejects one cent over', () => {
  expect(decide(5000.01)).toBe('rejected');
  expect(left()).toBe(0);
});
`,
  'e2e/day.e2e.ts': `
test('a customer sends a transfer', async () => {
  await expect(answer).toHaveText('Sent');
});
`,
};
const APPROVED = 'Test removed: merged two duplicate checks into one, approved by Katarzyna';

let repo: ScratchRepo;
const guard = (prBody?: string) => repo.run('test-guard.mjs', prBody);
afterEach(() => repo.cleanUp());

describe('test guard: nothing removed', () => {
  it('passes when no test changed', () => {
    repo = scratchRepo(MAIN);
    expect(guard('')).toMatchObject({ code: 0 });
  });

  it('passes when tests and assertions are added', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'tests/new.test.ts': `it('rejects zero', () => { expect(decide(0)).toBe('rejected'); });` });
    const result = guard('');
    expect(result.code).toBe(0);
    expect(result.output).toContain('4 test cases written, 5 expect() calls, 0 skipped');
  });

  it('passes when a test moves to another file', () => {
    repo = scratchRepo(MAIN);
    repo.remove('e2e/day.e2e.ts');
    repo.change({ 'e2e/customer-day.e2e.ts': MAIN['e2e/day.e2e.ts'] });
    expect(guard('')).toMatchObject({ code: 0 });
  });
});

describe('test guard: weakened without a named approval', () => {
  it.each`
    change                         | edit
    ${'an assertion is deleted'}   | ${(text: string) => text.replace("  expect(left()).toBe(0);\n", '')}
    ${'a test is deleted'}         | ${(text: string) => text.slice(0, text.indexOf("it('rejects one cent over'"))}
    ${'a test is skipped'}         | ${(text: string) => text.replace("it('rejects", "it.skip('rejects")}
    ${'one test is focused'}       | ${(text: string) => text.replace("it('rejects", "it.only('rejects")}
    ${'a test becomes a todo'}     | ${(text: string) => text.replace("it('rejects", "it.todo('rejects")}
  `('fails when $change', ({ edit }) => {
    repo = scratchRepo(MAIN);
    repo.change({ 'tests/limit.test.ts': edit(MAIN['tests/limit.test.ts']) });
    const result = guard('No approval line here.');
    expect(result.code).toBe(1);
    expect(result.output).toContain('Test removed: <what and why>, approved by <name>');
  });

  it('fails when a whole test file is deleted', () => {
    repo = scratchRepo(MAIN);
    repo.remove('e2e/day.e2e.ts');
    expect(guard('')).toMatchObject({ code: 1 });
  });

  it('fails when a Playwright test is marked fixme', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'e2e/day.e2e.ts': MAIN['e2e/day.e2e.ts'].replace("test('a customer", "test.fixme('a customer") });
    expect(guard('')).toMatchObject({ code: 1 });
  });

  it('says what dropped, compared with main', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'tests/limit.test.ts': MAIN['tests/limit.test.ts'].replace("  expect(left()).toBe(0);\n", '') });
    expect(guard('').output).toContain('expect() calls 4 → 3');
  });

  it('fails when the line has a reason but no approver', () => {
    repo = scratchRepo(MAIN);
    repo.remove('e2e/day.e2e.ts');
    expect(guard('Test removed: the page is gone').code).toBe(1);
  });
});

describe('test guard: a test commented out is removed', () => {
  const REJECTS = MAIN['tests/limit.test.ts'].slice(MAIN['tests/limit.test.ts'].indexOf("it('rejects"));
  it.each`
    style                | wrap
    ${'line comments'}   | ${(text: string) => text.replace(/^/gm, '// ')}
    ${'a block comment'} | ${(text: string) => `/*\n${text}*/\n`}
  `('fails when a test is hidden in $style', ({ wrap }) => {
    repo = scratchRepo(MAIN);
    repo.change({ 'tests/limit.test.ts': MAIN['tests/limit.test.ts'].replace(REJECTS, wrap(REJECTS)) });
    expect(guard('No approval line here.')).toMatchObject({ code: 1 });
  });
});

// Every way Vitest (test API: skip, only, todo, fails, skipIf, runIf, options, context.skip) and
// Playwright (test.skip, only, fixme, fail, test.describe.*) can stop a test from running or passing.
describe('test guard: every skip, focus and expected-failure form counts', () => {
  const REJECTS = "it('rejects one cent over', () => {";
  it.each`
    form                                 | line
    ${'it.fails'}                        | ${"it.fails('rejects one cent over', () => {"}
    ${'it.skipIf'}                       | ${"it.skipIf(true)('rejects one cent over', () => {"}
    ${'it.runIf'}                        | ${"it.runIf(false)('rejects one cent over', () => {"}
    ${'it.concurrent.skip'}              | ${"it.concurrent.skip('rejects one cent over', () => {"}
    ${'describe.skipIf'}                 | ${"describe.skipIf(true)('limits', () => {}); it('rejects one cent over', () => {"}
    ${'the skip option'}                 | ${"it('rejects one cent over', { skip: true }, () => {"}
    ${'context.skip()'}                  | ${"it('rejects one cent over', (context) => { context.skip();"}
    ${'skip() taken from the context'}   | ${"it('rejects one cent over', ({ skip }) => { skip();"}
    ${'testInfo.fixme()'}                | ${"it('rejects one cent over', (_, testInfo) => { testInfo.fixme();"}
    ${'testInfo.fail()'}                 | ${"it('rejects one cent over', (_, testInfo) => { testInfo.fail();"}
    ${'a skip after other code'}         | ${"const x = 1; it.skip('rejects one cent over', () => {"}
  `('fails on $form', ({ line }) => {
    repo = scratchRepo(MAIN);
    repo.change({ 'tests/limit.test.ts': MAIN['tests/limit.test.ts'].replace(REJECTS, line) });
    const result = guard('No approval line here.');
    expect(result.code).toBe(1);
    expect(result.output).toContain('skipped or focused 0 → 1');
  });

  it.each`
    form
    ${'test.describe.skip'}
    ${'test.describe.fixme'}
    ${'test.describe.only'}
  `('fails on Playwright $form', ({ form }) => {
    repo = scratchRepo(MAIN);
    repo.change({ 'e2e/day.e2e.ts': `${form}('a day', () => {\n${MAIN['e2e/day.e2e.ts']}});\n` });
    const result = guard('No approval line here.');
    expect(result.code).toBe(1);
    expect(result.output).toContain('skipped or focused 0 → 1');
  });

  it('fails on Playwright test.fail, a test expected to fail', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'e2e/day.e2e.ts': MAIN['e2e/day.e2e.ts'].replace("test('a customer", "test.fail('a customer") });
    const result = guard('No approval line here.');
    expect(result.code).toBe(1);
    expect(result.output).toContain('skipped or focused 0 → 1');
  });
});

describe('test guard: weakened with a named approval', () => {
  it('passes with a warning that quotes the approval', () => {
    repo = scratchRepo(MAIN);
    repo.remove('e2e/day.e2e.ts');
    const result = guard(`## What and why\n\n${APPROVED}\n`);
    expect(result.code).toBe(79);
    expect(result.output).toContain('approved by Katarzyna');
  });
});

// In CI the named approver must be a code owner with an APPROVED review on the PR (unit tests:
// review-approval.test.ts). The guard runs from a copy of scripts/ beside its own .github/CODEOWNERS, as CI
// runs the base branch's copy. GitHub's answer is stood in for by a data: URL; the "#" drops the path the guard appends.
describe('test guard: in CI, the approver named in the line has approved on GitHub', () => {
  const answering = (reviews: unknown[]) => `data:application/json,${encodeURIComponent(JSON.stringify(reviews))}#`;
  const ci = (reviews: unknown[]) => ({
    GITHUB_ACTIONS: 'true', GITHUB_TOKEN: 'synthetic-token', GITHUB_REPOSITORY: 'owner/repo', PR_NUMBER: '7', GITHUB_API_URL: answering(reviews),
  });
  const LINE = 'Test removed: merged two duplicate checks into one, approved by qa-lead';
  const OWNERS = '/tests/ @qa-lead\n/e2e/ @qa-lead\n';

  it('passes with a warning when the named login approved', () => {
    repo = scratchRepo(MAIN, { codeowners: OWNERS });
    repo.remove('e2e/day.e2e.ts');
    const result = repo.run('test-guard.mjs', LINE, ci([{ user: { login: 'qa-lead' }, state: 'APPROVED' }]));
    expect(result.code).toBe(79);
    expect(result.output).toContain('qa-lead approved this PR on GitHub');
  });

  it('fails when only someone else approved', () => {
    repo = scratchRepo(MAIN, { codeowners: OWNERS });
    repo.remove('e2e/day.e2e.ts');
    const result = repo.run('test-guard.mjs', LINE, ci([{ user: { login: 'someone-else' }, state: 'APPROVED' }]));
    expect(result.code).toBe(1);
    expect(result.output).toContain('qa-lead has no approving review on this PR');
  });

  it('fails when the login that approved is not a code owner', () => {
    repo = scratchRepo(MAIN, { codeowners: '/tests/ @someone-else\n' });
    repo.remove('e2e/day.e2e.ts');
    const result = repo.run('test-guard.mjs', LINE, ci([{ user: { login: 'qa-lead' }, state: 'APPROVED' }]));
    expect(result.code).toBe(1);
    expect(result.output).toContain('qa-lead is not a code owner');
  });

  it('fails when the base branch has no CODEOWNERS to check against', () => {
    repo = scratchRepo(MAIN, { codeowners: null });
    repo.remove('e2e/day.e2e.ts');
    const result = repo.run('test-guard.mjs', LINE, ci([{ user: { login: 'qa-lead' }, state: 'APPROVED' }]));
    expect(result.code).toBe(1);
    expect(result.output).toContain("CI can't read the code owners");
  });

  it('fails when CI has no token or PR number to read the reviews', () => {
    repo = scratchRepo(MAIN);
    repo.remove('e2e/day.e2e.ts');
    const result = repo.run('test-guard.mjs', LINE, { GITHUB_ACTIONS: 'true' });
    expect(result.code).toBe(1);
    expect(result.output).toContain("can't read the PR's reviews");
  });
});

describe('test guard: on a laptop, before there is a PR description', () => {
  it('names the approver without checking it, and says so', () => {
    repo = scratchRepo(MAIN);
    repo.remove('e2e/day.e2e.ts');
    const result = guard(APPROVED);
    expect(result.code).toBe(79);
    expect(result.output).toContain('not checked against GitHub reviews here');
  });


  it('warns instead of failing, and says what CI will need', () => {
    repo = scratchRepo(MAIN);
    repo.remove('e2e/day.e2e.ts');
    const result = guard();
    expect(result.code).toBe(79);
    expect(result.output).toContain('CI will fail unless the PR description has a line');
  });
});

describe('test guard: a removed test is named, even when the totals stay equal', () => {
  it('fails when a real test is swapped for an empty one with the same counts', () => {
    repo = scratchRepo(MAIN);
    const swapped = MAIN['tests/limit.test.ts'].replace(
      /it\('rejects one cent over'[\s\S]*$/,
      "it('works', () => {\n  expect(true).toBe(true);\n  expect(1).toBe(1);\n});\n",
    );
    repo.change({ 'tests/limit.test.ts': swapped });
    const result = guard('No approval line here.');
    expect(result.code).toBe(1);
    expect(result.output).toContain('tests/limit.test.ts > rejects one cent over');
  });

  it('names a test inside a describe by its full title', () => {
    const nested = { 'tests/limit.test.ts': `describe('REQ-TL-1 limit', () => {\n${MAIN['tests/limit.test.ts']}});\n` };
    repo = scratchRepo(nested);
    repo.change({ 'tests/limit.test.ts': nested['tests/limit.test.ts'].replace("it('rejects one cent over'", "it('rejects over'") });
    expect(guard('').output).toContain('tests/limit.test.ts > REQ-TL-1 limit > rejects one cent over');
  });

  it('says a renamed test counts as removed and needs a code owner to approve it', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'tests/limit.test.ts': MAIN['tests/limit.test.ts'].replace("'rejects one cent over'", "'rejects a cent over'") });
    const result = guard('No approval line here.');
    expect(result.code).toBe(1);
    expect(result.output).toContain('A renamed test counts as removed plus added');
    expect(result.output).toContain('code owner');
  });
});

// The runners decide which files are tests: vitest.config.ts `include`/`exclude`, playwright.config.ts
// `testDir`/`testMatch`/`testIgnore`. A test in a file they no longer load is gone.
describe('test guard: a test file the runner no longer loads is removed', () => {
  const VITEST = `export default defineConfig({ test: { include: ['tests/**/*.test.ts'] } });\n`;
  const PLAYWRIGHT = `export default defineConfig({\n  projects: [\n    { name: 'e2e', testDir: 'e2e', testMatch: '*.e2e.ts' },\n  ],\n});\n`;
  const WITH_CONFIGS = { ...MAIN, 'vitest.config.ts': VITEST, 'playwright.config.ts': PLAYWRIGHT };

  it('passes with the runner configs when nothing changed', () => {
    repo = scratchRepo(WITH_CONFIGS);
    expect(guard('').output).toContain('3 test cases written');
  });

  it.each`
    change                                       | from                     | to
    ${'a Vitest file is renamed off the pattern'} | ${'tests/limit.test.ts'} | ${'tests/limit.ts'}
    ${'a Playwright file is renamed off it'}      | ${'e2e/day.e2e.ts'}      | ${'e2e/day.ts'}
  `('fails when $change', ({ from, to }) => {
    repo = scratchRepo(WITH_CONFIGS);
    repo.remove(from);
    repo.change({ [to]: WITH_CONFIGS[from as keyof typeof MAIN] });
    const result = guard('No approval line here.');
    expect(result.code).toBe(1);
    expect(result.output).toContain(`${from} > `);
  });

  it.each`
    config                    | edit
    ${'vitest.config.ts'}     | ${(text: string) => text.replace("include: ['tests/**/*.test.ts']", "include: ['tests/**/*.test.ts'], exclude: ['tests/limit.test.ts']")}
    ${'playwright.config.ts'} | ${(text: string) => text.replace("testMatch: '*.e2e.ts'", "testMatch: '*.e2e.ts', testIgnore: 'day*'")}
  `('fails when $config stops loading a test file', ({ config, edit }) => {
    repo = scratchRepo(WITH_CONFIGS);
    repo.change({ [config]: edit(WITH_CONFIGS[config as 'vitest.config.ts']) });
    expect(guard('No approval line here.')).toMatchObject({ code: 1 });
  });

  it.each`
    change                                  | edit
    ${'sets its patterns from a variable'}  | ${(r: ScratchRepo) => r.change({ 'vitest.config.ts': VITEST.replace("['tests/**/*.test.ts']", 'patterns') })}
    ${'has a second exclude'}               | ${(r: ScratchRepo) => r.change({ 'vitest.config.ts': VITEST.replace('test: {', "optimizeDeps: { exclude: [] }, test: { exclude: ['tests/limit.test.ts'],") })}
    ${'is deleted'}                         | ${(r: ScratchRepo) => r.remove('vitest.config.ts')}
  `("fails when the Vitest config $change, so it can't read which files run", ({ edit }) => {
    repo = scratchRepo(WITH_CONFIGS);
    edit(repo);
    const result = guard('No approval line here.');
    expect(result.code).toBe(1);
    expect(result.output).toContain("can't read which test files vitest.config.ts loads");
  });
});

describe('test guard: the approval is a code owner review, the line only records it', () => {
  it.each(['/tests/', '/e2e/', '/smoke/', '/vitest.config.ts', '/playwright.config.ts', '/stryker.config.mjs'])(
    '%s needs a code owner',
    (path) => {
      const owners = readFileSync(new URL('../.github/CODEOWNERS', import.meta.url), 'utf8');
      expect(owners.split('\n').map((line) => line.split(/\s+/))).toContainEqual([path, '@ksycz']);
    },
  );
});
