// The PR description check (scripts/pr-description.mjs), run the way CI runs it: the description in PR_BODY,
// in a throwaway repo whose changes decide whether this is a code change or docs-only.
import { afterEach, describe, expect, it } from 'vitest';
import { scratchRepo, type ScratchRepo } from './scratch-repo';

const CODE_CHANGE = { 'src/limit.ts': 'export const limit = 2;\n' };
const DOCS_CHANGE = { 'docs/notes.md': 'More notes.\n' };

let repo: ScratchRepo | undefined;
afterEach(() => repo?.cleanUp());

/** Runs the check on `body`, in a repo where `changes` are this PR's changes. */
const check = (body: string, changes: Record<string, string> = CODE_CHANGE) => {
  repo = scratchRepo({ 'src/limit.ts': 'export const limit = 1;\n', 'docs/notes.md': 'Notes.\n' });
  repo.change(changes);
  const run = repo.run('pr-description.mjs', body);
  return { passed: run.code === 0, output: run.output };
};

const TIER_1 = `- **Requirement:** REQ-TL-1
- **Risks touched:** RISK-TL-BOUNDARY
- **Test intent:** A transfer of exactly the limit is approved; the test fails if it is rejected.`;

const description = (
  howTo = 'Open http://localhost:4310 and send 5000.00: it is sent.',
  tier1 = TIER_1,
  notTested = 'The page on a phone screen: no phone browser in CI yet.',
) => `
## What and why

Adds the transfer page.

## Tier 1 only

${tier1}

## How to test locally

\`\`\`bash
npm ci
npm run gates
\`\`\`

${howTo}

## Not tested, and why

${notTested}

## Checklist

- [x] Only synthetic data, no secrets
`;

describe('PR description check', () => {
  it('passes a description with every section and its own steps to test', () => {
    expect(check(description()).passed).toBe(true);
  });

  it('fails the untouched template: the default commands alone prove nothing about this change', () => {
    const result = check(description('<!-- Add the exact steps a reviewer can run to see this change work. -->'));
    expect(result.passed).toBe(false);
    expect(result.output).toContain('has only the default npm ci / npm run gates');
  });

  it.each(['What and why', 'Tier 1 only', 'How to test locally', 'Not tested, and why', 'Checklist'])('fails when "%s" is missing', (title) => {
    const result = check(description().replace(`## ${title}`, '## Something else'));
    expect(result.passed).toBe(false);
    expect(result.output).toContain(`"## ${title}" section is missing`);
  });

  it('fails a section that holds only the template comment', () => {
    const result = check(description().replace('Adds the transfer page.', '<!-- One or two sentences. -->'));
    expect(result.passed).toBe(false);
    expect(result.output).toContain('"## What and why" section is empty');
  });

  it('fails an empty description', () => {
    expect(check('').passed).toBe(false);
  });

  it('accepts Windows line endings from the GitHub web editor', () => {
    expect(check(description().replace(/\n/g, '\r\n')).passed).toBe(true);
  });
});

describe('PR description check: what was not tested', () => {
  it('accepts "Nothing" as an answer', () => {
    expect(check(description(undefined, undefined, 'Nothing.')).passed).toBe(true);
  });

  it('fails when the section holds only the template comment', () => {
    const result = check(description(undefined, undefined, '<!-- What this PR leaves untested, and why. -->'));
    expect(result.passed).toBe(false);
    expect(result.output).toContain('"## Not tested, and why" section is empty');
  });

  it('asks for it on a docs-only change too', () => {
    const result = check(description().replace('## Not tested, and why', '## Something else'), DOCS_CHANGE);
    expect(result.passed).toBe(false);
    expect(result.output).toContain('"## Not tested, and why" section is missing');
  });
});

describe('PR description check: Tier 1 section on a code change', () => {
  it.each(['Requirement', 'Risks touched', 'Test intent'])('fails when "%s" holds only the template comment', (field) => {
    const tier1 = TIER_1.replace(new RegExp(`(\\*\\*${field}:\\*\\*).*`), '$1 <!-- e.g. … -->');
    const result = check(description(undefined, tier1));
    expect(result.passed).toBe(false);
    expect(result.output).toContain(`"${field}" in "## Tier 1 only" is empty`);
  });

  it('fails when a field is left out of the section', () => {
    const result = check(description(undefined, TIER_1.split('\n').slice(0, 2).join('\n')));
    expect(result.passed).toBe(false);
    expect(result.output).toContain('"Test intent" in "## Tier 1 only" is empty');
  });

  it('accepts "None" with a reason, for a code change that touches no requirement', () => {
    const tier1 = '- **Requirement:** None: a gate script\n- **Risks touched:** None\n- **Test intent:** The script fails a bad description.';
    expect(check(description(undefined, tier1)).passed).toBe(true);
  });

  it('asks for it when no files changed, to be safe', () => {
    expect(check(description().replace('## Tier 1 only', '## Something else'), {}).passed).toBe(false);
  });
});

describe('PR description check: docs-only change', () => {
  it('passes without the Tier 1 section, since no gate on code runs', () => {
    expect(check(description().replace(/## Tier 1 only[\s\S]*?(?=## How)/, ''), DOCS_CHANGE).passed).toBe(true);
  });

  it('passes the template comments left in the Tier 1 section', () => {
    const tier1 = '- **Requirement:** <!-- e.g. REQ-TL-1 -->\n- **Risks touched:** <!-- e.g. RISK-TL-BOUNDARY -->\n- **Test intent:** <!-- … -->';
    expect(check(description(undefined, tier1), DOCS_CHANGE).passed).toBe(true);
  });
});
