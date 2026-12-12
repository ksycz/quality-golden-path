// The new-dependency check (scripts/new-dependency.mjs): every package a PR adds must exist on npm
// and be named in the description with a reason. Run against a throwaway repo, as CI runs it.
// Two tests ask the real npm registry, as CI does; they need a network connection.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { scratchRepo, type ScratchRepo } from './scratch-repo';

const pkg = (devDependencies: Record<string, string>) =>
  JSON.stringify({ name: 'demo', dependencies: { 'fast-check': '4.0.0' }, devDependencies }, null, 2);
const MAIN = { 'package.json': pkg({ vitest: '5.1.1' }) };
// A name no one would publish: what a code model invents when it guesses a package.
const MADE_UP = 'qgp-transfer-limit-helpers-that-do-not-exist';

let repo: ScratchRepo;
const check = (prBody?: string, env?: NodeJS.ProcessEnv) => repo.run('new-dependency.mjs', prBody, env);
afterEach(() => repo.cleanUp());

describe('new-dependency check', () => {
  it('passes when no package is added', () => {
    repo = scratchRepo(MAIN);
    expect(check('')).toMatchObject({ code: 0 });
  });

  it('passes when a package is removed or its version changes', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'package.json': JSON.stringify({ name: 'demo', devDependencies: { vitest: '5.2.0' } }) });
    expect(check('')).toMatchObject({ code: 0 });
  });

  it('fails a new package the description does not name, before asking npm', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'package.json': pkg({ vitest: '5.1.1', [MADE_UP]: '1.0.0' }) });
    const result = check('## What and why\n\nAdds a helper.');
    expect(result.code).toBe(1);
    expect(result.output).toContain(`New dependency: ${MADE_UP}: <why it is needed>`);
  });

  it('fails a package that does not exist on npm, even when the description names it', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'package.json': pkg({ vitest: '5.1.1', [MADE_UP]: '1.0.0' }) });
    const result = check(`New dependency: ${MADE_UP}: formats the limit`);
    expect(result.code).toBe(1);
    expect(result.output).toContain(`${MADE_UP} does not exist on npm`);
  });

  it('gives the same reason under "npm run -s", which silences npm\'s own messages', () => {
    // npm run -s check:deps (how npm run gates runs it) hands npm_config_loglevel=silent to the npm it starts.
    repo = scratchRepo(MAIN);
    repo.change({ 'package.json': pkg({ vitest: '5.1.1', [MADE_UP]: '1.0.0' }) });
    const result = check(`New dependency: ${MADE_UP}: formats the limit`, { npm_config_loglevel: 'silent' });
    expect(result.code).toBe(1);
    expect(result.output).toContain(`${MADE_UP} does not exist on npm`);
  });

  it('passes a real package that the description names with a reason', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'package.json': pkg({ vitest: '5.1.1', 'is-number': '7.0.0' }) });
    const result = check('New dependency: is-number: checks the typed amount');
    expect(result.code).toBe(0);
    expect(result.output).toContain('is-number');
  });

  it('does not accept the name alone, without a reason', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'package.json': pkg({ vitest: '5.1.1', 'is-number': '7.0.0' }) });
    expect(check('New dependency: is-number').code).toBe(1);
  });

  it("asks the public npm registry even when the PR adds an .npmrc that points elsewhere", () => {
    // A PR's own .npmrc could send "npm view" to a server that says every made-up name exists.
    repo = scratchRepo(MAIN);
    repo.change({
      'package.json': pkg({ vitest: '5.1.1', 'is-number': '7.0.0' }),
      '.npmrc': 'registry=http://127.0.0.1:9/\nfetch-retries=0\n',
    });
    const result = check('New dependency: is-number: checks the typed amount');
    expect(result.output).not.toContain("Couldn't ask npm");
    expect(result.code).toBe(0);
  });

  it('rejects a name npm would read as an option', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'package.json': pkg({ vitest: '5.1.1', '--registry=http://evil.test': '1.0.0' }) });
    const result = check('New dependency: --registry=http://evil.test: anything');
    expect(result.code).toBe(1);
    expect(result.output).toContain('not a valid npm package name');
  });

  it('on a laptop, before there is a description, warns and says what CI will need', () => {
    repo = scratchRepo(MAIN);
    repo.change({ 'package.json': pkg({ vitest: '5.1.1', 'is-number': '7.0.0' }) });
    const result = check();
    expect(result.code).toBe(79);
    expect(result.output).toContain('CI will fail unless the PR description has a line');
  });
});

describe('New-packages check: runs before any job installs packages', () => {
  // npm ci installs every package in package-lock.json, and a test that imports one runs its code.
  // So a package the check would reject must never be installed: every job that installs waits for the check.
  const workflow = readFileSync(new URL('../.github/workflows/quality.yml', import.meta.url), 'utf8');
  /** The text of each job in the workflow, keyed by its id. */
  const jobs = Object.fromEntries(
    workflow
      .split(/^ {2}(?=[\w-]+:\s*$)/m)
      .slice(1)
      .map((text) => [text.slice(0, text.indexOf(':')), text]),
  );
  /** The job ids a job waits for, from "needs: x" or "needs: [x, y]". */
  const needs = (id: string) =>
    (jobs[id]?.match(/^ {4}needs: \[?([^\]\n]*)\]?$/m)?.[1] ?? '').split(',').map((name) => name.trim()).filter(Boolean);
  const installers = Object.keys(jobs).filter((id) => /^\s+run: npm ci\b/m.test(jobs[id] ?? ''));

  it('runs in its own job, which installs nothing', () => {
    expect(jobs.packages).toMatch(/^\s+run: node trusted\/scripts\/new-dependency\.mjs$/m);
    expect(jobs.packages).not.toMatch(/npm ci|npm install|setup-node/);
  });

  it("runs the base branch's copy of the check, so a PR that changes the script is judged by the old one", () => {
    // A second checkout of the base commit into its own folder, without git credentials.
    const steps = (jobs.packages ?? '').split(/^ {6}- /m);
    const trusted = steps.find((step) => /^\s+path: trusted$/m.test(step)) ?? '';
    expect(trusted).toMatch(/^\s*uses: actions\/checkout@/m);
    expect(trusted).toMatch(/^\s+ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}$/m);
    expect(trusted).toMatch(/^\s+persist-credentials: false$/m);
    // The script runs from that folder, with the PR's checkout as the working directory: the PR's package.json, the base's rules.
    const run = steps.find((step) => /new-dependency\.mjs/.test(step)) ?? '';
    expect(run).toMatch(/^\s+run: node trusted\/scripts\/new-dependency\.mjs$/m);
    expect(run).not.toMatch(/working-directory/);
    // The PR's own checkout still has the full history the check compares package.json against.
    expect(steps[1]).toMatch(/^uses: actions\/checkout@[\s\S]*fetch-depth: 0/);
  });

  it('runs only once: the other PR checks no longer run it', () => {
    expect(jobs.cheap).not.toMatch(/new-dependency/);
  });

  it('every job that runs npm ci waits for it', () => {
    expect(installers).toEqual(expect.arrayContaining(['fast', 'evidence', 'smoke', 'e2e']));
    for (const id of installers) expect({ id, needs: needs(id) }).toEqual({ id, needs: expect.arrayContaining(['packages']) });
  });

  it('the other PR checks hold back no job that installs', () => {
    for (const id of installers) expect({ id, needs: needs(id) }).toEqual({ id, needs: expect.not.arrayContaining(['cheap']) });
  });

  it('the final gate waits for it and fails when it fails', () => {
    expect(needs('gate')).toContain('packages');
    expect(jobs.gate).toMatch(/^\s+PACKAGES: \$\{\{ needs\.packages\.result \}\}$/m);
    expect(jobs.gate).toMatch(/^\s+for result in .*"\$PACKAGES"/m);
  });
});

describe('New-packages check: a dashboard publish by hand installs only code from main', () => {
  // The dashboard workflow runs npm ci. Its normal trigger waits for a passing Quality gates run on main,
  // which includes the check; a run started by hand must not install a branch that never passed it.
  const workflow = readFileSync(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');
  const build = workflow.split(/^ {2}(?=[\w-]+:\s*$)/m).find((text) => text.startsWith('build:')) ?? '';
  /** The build job's if: condition, folded onto one line, split at each "||". */
  const clauses = (build.match(/^ {4}if: >-\n((?: {6}.*\n)+)/m)?.[1] ?? '')
    .replace(/\s+/g, ' ')
    .split('||')
    .map((clause) => clause.trim());

  it('the build job installs packages', () => {
    expect(build).toMatch(/^\s+run: npm ci\b/m);
  });

  it('a run by hand builds only from main', () => {
    const byHand = clauses.filter((clause) => clause.includes("'workflow_dispatch'"));
    expect(byHand).not.toEqual([]);
    for (const clause of byHand) expect(clause).toContain("github.ref == 'refs/heads/main'");
  });
});
