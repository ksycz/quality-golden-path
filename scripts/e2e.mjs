// End-to-end tests in a real browser: npm run e2e
//
// Needs Chromium for Playwright. If it isn't installed on this machine, the gate shows SKIP
// with the install command instead of failing; CI always installs it and always runs the tests.

import { spawnSync } from 'node:child_process';
import { SKIP_CODE } from './lib.mjs';

// --global-timeout caps the whole run, server start included: the tests take 2-6 s in CI (32 runs, 2026-12-12 to 13),
// so 2 minutes stops a hung browser or server and still leaves room for a slow runner.
const run = spawnSync('npx', ['playwright', 'test', '--project=e2e', '--global-timeout=120000'], {
  encoding: 'utf8',
});
const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;

if (/Executable doesn't exist|npx playwright install/.test(output) && !process.env.CI) {
  console.log('– Chromium not installed here: run npx playwright install chromium');
  process.exit(SKIP_CODE);
}
process.stdout.write(output);
process.exit(run.status ?? 1);
