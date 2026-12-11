// Which changed files the mutation gate mutates (scripts/mutation-changed.mjs).
// The list comes from stryker.config.mjs, so the gate and a full `npm run mutation` agree on what counts as code.
import { describe, expect, it } from 'vitest';
import stryker from '../stryker.config.mjs';
import { filesToMutate } from '../scripts/lib.mjs';

const mutate = (files: string[]) => filesToMutate(files, stryker.mutate);

describe('Mutation gate scope: changed code is mutated', () => {
  it.each([
    'src/transfer-limit.ts',
    'src/money/rounding.ts', // in a subfolder
    '.claude/hooks/command-guard.ts', // the agent guard is code with rules, so its tests must catch real bugs too
    '.claude/hooks/file-guard.ts',
    'scripts/payment-data.mjs', // the payment data scanner is code with rules: a miss lets real card data merge
  ])('mutates %s', (file) => {
    expect(mutate([file])).toEqual([file]);
  });
});

describe('Mutation gate scope: everything else is left alone', () => {
  it.each([
    'src/server.ts', // wiring with no logic, excluded in stryker.config.mjs
    'tests/command-guard.test.ts', // tests are never mutated
    'scripts/mutation-changed.mjs',
    '.claude/settings.json',
    'docs/learning/mutation-testing.md',
    'src/transfer-page.html',
    'ROADMAP.md',
  ])('does not mutate %s', (file) => {
    expect(mutate([file])).toEqual([]);
  });

  it('keeps only the code files from a mixed change, in order', () => {
    expect(mutate(['README.md', '.claude/hooks/command-guard.ts', 'src/server.ts', 'src/euros.ts'])).toEqual([
      '.claude/hooks/command-guard.ts',
      'src/euros.ts',
    ]);
  });
});
