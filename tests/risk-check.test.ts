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
    repo = scratchRepo({ 'risks.yml': 'risks:\n  - id: RISK-A\n', 'tests/a.test.ts': "describe('RISK-A: the rule', () => {});" });
    expect(repo.run('risk-check.mjs').code).toBe(0);
  });
});
