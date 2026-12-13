// The run summary (scripts/ci-summary.mjs): for mutation testing it also writes the evidence file CI keeps
// as a run artifact, with the score and every surviving mutant, so the evidence outlives the job's log.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve('scripts/ci-summary.mjs');
const LOG = 'All files | 75.00 | 75.00 | 3 | 0 | 1 | 0 | 0 |\n';
const REPORT = {
  files: {
    'src/limit.ts': {
      source: 'export const ok = (cents: number) =>\n  cents <= 500000;\n',
      mutants: [
        { status: 'Killed', location: { start: { line: 2 } }, replacement: 'cents < 500000' },
        { status: 'Survived', location: { start: { line: 2 } }, replacement: 'true' },
      ],
    },
  },
};

let dir: string;
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function summarise(kind: string, withReport = true) {
  dir = mkdtempSync(join(tmpdir(), 'ci-summary-'));
  writeFileSync(join(dir, 'mutation.log'), LOG);
  if (withReport) {
    mkdirSync(join(dir, 'reports/mutation'), { recursive: true });
    writeFileSync(join(dir, 'reports/mutation/mutation.json'), JSON.stringify(REPORT));
  }
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, NO_COLOR: '1' };
  const run = spawnSync('node', [SCRIPT, kind, 'mutation.log', 'evidence.json'], { cwd: dir, env, encoding: 'utf8' });
  expect(run.status).toBe(0);
  return JSON.parse(readFileSync(join(dir, 'evidence.json'), 'utf8'));
}

describe('mutation evidence kept as a run artifact', () => {
  it('writes the score and every surviving mutant, not the killed ones', () => {
    expect(summarise('mutation')).toEqual({
      kind: 'mutation',
      score: '75.00% · 3 killed, 1 survived',
      survived: [{ where: 'src/limit.ts:2', code: 'cents <= 500000;', changedTo: 'true' }],
    });
  });

  it('writes the nightly full run under its own kind', () => {
    expect(summarise('mutation-full')).toMatchObject({ kind: 'mutation-full', score: '75.00% · 3 killed, 1 survived' });
  });

  it('writes the score with no survivors when Stryker left no report', () => {
    expect(summarise('mutation', false)).toEqual({ kind: 'mutation', score: '75.00% · 3 killed, 1 survived', survived: [] });
  });
});
