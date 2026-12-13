// Turns a gate's saved output into a one-line result for the GitHub run page.
// Run (CI only): node scripts/ci-summary.mjs <tests|risks|mutation|mutation-full|smoke|e2e> <log file> [evidence file]
// mutation-full is the nightly run on all code (nightly-full.yml): the same result, its own heading.
//
// It writes the result two ways:
//   - as a job output, so the final "gate" job can put it in its table on the run's Summary page;
//   - as a short section in this job's own summary, with the detail a reader needs when it fails
//     (the surviving mutants, or each smoke test and whether it passed).
//   - for mutation, and when an evidence file is named, as JSON with the score and every surviving mutant,
//     which the workflow uploads as a run artifact so the evidence outlives the job's log.
// It never fails the job: the gate step itself already passed or failed.

import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { stripVTControlCharacters } from 'node:util'; // removes colour codes from the saved log
import { RESULT } from './lib.mjs';

const [kind, logFile, evidenceFile] = process.argv.slice(2);
const log = existsSync(logFile) ? stripVTControlCharacters(readFileSync(logFile, 'utf8')) : '';
const result = RESULT[kind === 'mutation-full' ? 'mutation' : kind]?.(log) ?? 'no result: see the job log';

const sections = { tests: 'Tests', risks: 'Risks have tests', mutation: 'Mutation score on changed code', 'mutation-full': 'Mutation score on all code', smoke: 'Smoke tests', e2e: 'End-to-end tests' };
const lines = [`### ${sections[kind] ?? kind}`, '', `**${result}**`, ''];

// Mutation: list every surviving mutant, i.e. a code change no test noticed.
if (kind.startsWith('mutation')) {
  const report = existsSync('reports/mutation/mutation.json') ? JSON.parse(readFileSync('reports/mutation/mutation.json', 'utf8')) : { files: {} };
  const survived = Object.entries(report.files).flatMap(([file, { source, mutants }]) =>
    mutants
      .filter((m) => m.status === 'Survived')
      .map((m) => {
        const line = m.location.start.line;
        return { where: `${file}:${line}`, code: source.split('\n')[line - 1].trim(), changedTo: m.replacement ?? '' };
      }),
  );
  const cell = (text) => text.replaceAll('|', '\\|');
  if (survived.length > 0) {
    lines.push('Changes to the code that no test noticed:', '', '| Where | The code | Changed to, and every test still passed |', '|---|---|---|');
    lines.push(...survived.map((m) => `| \`${m.where}\` | \`${cell(m.code)}\` | \`${cell(m.changedTo)}\` |`), '');
  }
  if (evidenceFile) writeFileSync(evidenceFile, `${JSON.stringify({ kind, score: result, survived }, null, 2)}\n`);
}

// Playwright tests: one line per test, as its list reporter printed it.
if (kind === 'smoke' || kind === 'e2e') {
  const tests = log.split('\n').filter((line) => /^\s*[✓✘]/.test(line));
  if (tests.length > 0) lines.push(...tests.map((line) => `- ${line.trim().replace(/^✓\s+\d+\s+/, '✅ ').replace(/^✘\s+\d+\s+/, '❌ ').replace(/(?:\[\w+\] › )?\S+\.(?:smoke|e2e)\.ts:\d+:\d+ › /, '')}`), '');
}

if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${kind}=${result}\n`);
console.log(`${sections[kind] ?? kind}: ${result}`);
