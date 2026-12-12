// The risk check (scripts/risk-check.mjs): every risk in risks.yml has a test whose describe names the risk
// and its requirement. Run against a throwaway repo, as CI runs it. Made-up IDs, so these strings
// can't satisfy the real check for the real risks.
import { afterEach, describe, expect, it } from 'vitest';
import { scratchRepo, type ScratchRepo } from './scratch-repo';

const RISKS = `
risks:
  - id: RISK-A
    description: Something goes wrong.
    requirement: REQ-1
    likelihood: medium
`;

let repo: ScratchRepo;
const check = (testFile: string) => {
  repo = scratchRepo({ 'risks.yml': RISKS, 'tests/a.test.ts': testFile });
  return repo.run('risk-check.mjs');
};
afterEach(() => repo.cleanUp());

describe('risk check: a describe names each risk and its requirement', () => {
  it.each([
    ["describe('RISK-A · REQ-1: the rule', () => {});", 'single quotes'],
    ['describe("RISK-A · REQ-1: the rule", () => {});', 'double quotes'],
    ['describe(`REQ-1 proves RISK-A`, () => {});', 'a template string, in any order'],
    ["describe.each([1])('RISK-A · REQ-1/2: case %s', () => {});", 'describe.each, with a range of requirements'],
  ])('passes a describe that names both: %s (%s)', (file) => {
    const result = check(file);
    expect(result.code).toBe(0);
    expect(result.output).toContain('All 1 risks in risks.yml have a describe naming the risk and its requirement');
  });

  it.each([
    ["describe('the rule', () => { it('RISK-A · REQ-1: holds', () => {}); });", 'only an it() names them'],
    ['// RISK-A · REQ-1\ndescribe(\'the rule\', () => {});', 'only a comment names them'],
    ["describe('RISK-A: the rule', () => {});", 'the describe has no requirement'],
    ["describe('REQ-1: the rule', () => {});", 'the describe has no risk'],
    ["describe('RISK-A-LONGER · REQ-1: another risk', () => {});", 'only a longer risk ID'],
    ["describe('RISK-A · REQ-10: another requirement', () => {});", 'only a longer requirement ID'],
  ])('fails when %s (%s)', (file) => {
    const result = check(file);
    expect(result.code).toBe(1);
    expect(result.output).toContain('RISK-A (REQ-1)');
  });

  it('only reads test files', () => {
    repo = scratchRepo({ 'risks.yml': RISKS, 'tests/a.test.ts': '', 'docs/notes.ts': "describe('RISK-A · REQ-1', () => {});" });
    expect(repo.run('risk-check.mjs').code).toBe(1);
  });

  it('asks only for the risk when risks.yml gives it no requirement', () => {
    repo = scratchRepo({ 'risks.yml': 'risks:\n  - id: RISK-A\n    likelihood: low\n', 'tests/a.test.ts': "describe('RISK-A: the rule', () => {});" });
    expect(repo.run('risk-check.mjs').code).toBe(0);
  });
});

describe('risk check: each risk has a likelihood, so the list can be ranked', () => {
  const TEST_FILE = "describe('RISK-A · REQ-1: the rule', () => {});";
  const risks = (likelihood: string) => `
risks:
  - id: RISK-A
    description: Something goes wrong.
    requirement: REQ-1
${likelihood}
`;
  const run = (likelihood: string) => {
    repo = scratchRepo({ 'risks.yml': risks(likelihood), 'tests/a.test.ts': TEST_FILE });
    return repo.run('risk-check.mjs');
  };

  it.each(['low', 'medium', 'high'])('passes a risk whose likelihood is %s', (value) => {
    expect(run(`    likelihood: ${value}`).code).toBe(0);
  });

  it.each([
    ['', 'no likelihood'],
    ['    likelihood:', 'an empty likelihood'],
    ['    likelihood: High', 'a value in another case'],
    ['    likelihood: higher', 'a value that is not low, medium or high'],
    ['    # likelihood: high', 'a likelihood only in a comment'],
  ])('fails a risk with %j (%s), naming it', (line) => {
    const result = run(line);
    expect(result.code).toBe(1);
    expect(result.output).toContain('Risks without a likelihood of low, medium or high: RISK-A');
  });
});
