// fast-check settings for every property test, set once here (Vitest loads this file before each test file).
//
// The PR gate (`npm test`, `npm run gates`, Stryker's mutation runs) uses a fixed seed, so the same
// commit always tries the same inputs: a PR goes red because of its change, never because of a lucky draw.
// The nightly workflow (.github/workflows/nightly-properties.yml) passes a random FC_SEED and a larger
// FC_NUM_RUNS to search further. A failing input it finds becomes a permanent example in the test (README).
import fc from 'fast-check';

/** Fixed seed for the PR gate. Any integer works; it only has to stay the same between runs. */
const DEFAULT_SEED = 20_261_213;
/**
 * Runs per property on the PR gate: fast-check's own default of 100. The properties build their boundaries
 * on purpose, so 100 runs already meet them; 9 property checks × 100 runs take well under a second, and Stryker
 * repeats them for every mutant, so more runs would slow the mutation gate for little gain. The nightly run searches wider.
 */
const DEFAULT_NUM_RUNS = 100;

const fromEnv = (name: string, fallback: number): number => {
  const value = process.env[name];
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`${name} must be a whole number, got "${value}"`);
  return parsed;
};

fc.configureGlobal({ seed: fromEnv('FC_SEED', DEFAULT_SEED), numRuns: fromEnv('FC_NUM_RUNS', DEFAULT_NUM_RUNS) });
