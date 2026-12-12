// Risk check: every risk in risks.yml has a test whose describe names the risk and its requirement,
// and a likelihood of low, medium or high, so the list can be ranked.
// Run: npm run check:risks
//
// Fails with the IDs of risks that no describe title names, with the requirement it needs too. This
// keeps the risk list and the tests in step: a new risk without a test, or a deleted test, shows up
// straight away. Only describe titles count: an ID in an it() title or a comment says less about
// which tests prove the risk, and the Guide asks for both IDs in the describe.

import { readFileSync } from 'node:fs';
import { fail, pass, trackedTextFiles } from './lib.mjs';

// Each risk from risks.yml: "  - id: RISK-TL-BOUNDARY" and, in the same entry, "    requirement: REQ-TL-1"
// and "    likelihood: high". Impact isn't listed per risk: it is the service's tier, at the top of the file.
const risks = readFileSync('risks.yml', 'utf8')
  .split(/^\s*-\s*(?=id:)/m)
  .slice(1)
  .map((entry) => ({
    id: entry.match(/^id:\s*(\S+)/)?.[1],
    requirement: entry.match(/^\s*requirement:\s*(\S+)/m)?.[1],
    likelihood: entry.match(/^[ \t]*likelihood:[ \t]*(\S+)/m)?.[1],
  }));

const LIKELIHOODS = ['low', 'medium', 'high'];
const unranked = risks.filter(({ likelihood }) => !LIKELIHOODS.includes(likelihood));

// The title of every describe(...), describe.each(...)(...) and the like in the test files.
// The title is the first argument; for describe.each([...])('title', ...) it is the first argument of the second call.
const titles = trackedTextFiles()
  .filter((file) => /^tests\/.*\.test\.ts$/.test(file))
  .flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/\bdescribe(?:\.\w+)*(?:\([^)]*\))?\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)])
  .map((m) => m[2]);

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** True when `title` contains `id` as a whole ID: RISK-A matches "RISK-A: …", never "RISK-A-LONGER" or "RISK-AB". */
const names = (title, id) => new RegExp(`(^|[^\\w-])${escapeRegExp(id)}(?![\\w-])`).test(title);

const untested = risks.filter(({ id, requirement }) =>
  !titles.some((title) => names(title, id) && (!requirement || names(title, requirement))));
// Both lists are reported together, so one run shows everything to fix.
const problems = [];
if (untested.length > 0) {
  const list = untested.map(({ id, requirement }) => (requirement ? `${id} (${requirement})` : id)).join(', ');
  problems.push(`Risks without a describe naming the risk and its requirement: ${list}`);
}
if (unranked.length > 0) {
  problems.push(`Risks without a likelihood of low, medium or high: ${unranked.map(({ id }) => id).join(', ')}`);
}
if (problems.length > 0) fail(problems.join('\n'));
pass(`All ${risks.length} risks in risks.yml have a describe naming the risk and its requirement, and a likelihood`);
