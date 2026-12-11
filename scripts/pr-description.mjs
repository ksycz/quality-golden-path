// PR description check: the description follows .github/pull_request_template.md.
// Run: npm run check:description -- path/to/description.md   (CI passes the real description in PR_BODY)
//
// A reviewer needs to know why the change exists and how to see it work. Agents skip templates
// as readily as people do, so this is checked rather than asked for.
// "How to test locally" must say more than the template's default npm ci / npm run gates: those two
// lines prove the gates pass, not that this change does what it says.
// A code change also needs "Tier 1 only" filled in: the requirement, the risks touched and the test
// intent, each with text of its own ("None: <why>" is an answer). A docs-only change, decided from the
// changed files the way scripts/changes.mjs decides it, runs no gate on code and skips that section.
// "Not tested, and why" is on every PR: what the change leaves untested is a risk the reviewer should
// see, and "Nothing" is an answer.
// Changed files are compared with BASE_REF (CI sets it; locally origin/main), work not committed yet included.

import { readFileSync } from 'node:fs';
import { changedFilesWithLocal, fail, isCodeChange, pass } from './lib.mjs';

const TIER_1 = 'Tier 1 only';
const TIER_1_FIELDS = ['Requirement', 'Risks touched', 'Test intent'];

/** True unless every changed file is documentation. If git can't say what changed, ask for everything. */
function codeChange() {
  try {
    return isCodeChange(changedFilesWithLocal());
  } catch {
    return true;
  }
}
const code = codeChange();

const REQUIRED = ['What and why', ...(code ? [TIER_1] : []), 'How to test locally', 'Not tested, and why', 'Checklist'];
const DEFAULT_STEPS = [/^npm ci\b.*$/gm, /^npm run gates\b.*$/gm, /^```(bash)?$/gm];

const file = process.argv[2];
const body = (process.env.PR_BODY ?? (file ? readFileSync(file, 'utf8') : '')).replace(/\r\n/g, '\n');

/** The text under a "## <title>" heading, up to the next "## " heading, without HTML comments. */
function section(title) {
  const start = body.search(new RegExp(`^## ${title}\\s*$`, 'm'));
  if (start === -1) return null;
  const rest = body.slice(start).split('\n').slice(1).join('\n');
  const end = rest.search(/^## /m);
  return (end === -1 ? rest : rest.slice(0, end)).replace(/<!--[\s\S]*?-->/g, '').trim();
}

const problems = [];
for (const title of REQUIRED) {
  const text = section(title);
  if (text === null) problems.push(`the "## ${title}" section is missing`);
  else if (text === '') problems.push(`the "## ${title}" section is empty`);
}
// Each Tier 1 field is a line "- **Requirement:** REQ-TL-1": the label alone, left from the template, is empty.
const tier1 = code ? section(TIER_1) : null;
if (tier1 !== null) {
  for (const field of TIER_1_FIELDS) {
    const answer = tier1.match(new RegExp(`^\\s*[-*]\\s*\\*\\*${field}:\\*\\*[ \\t]*(\\S.*)?$`, 'm'));
    if (!answer?.[1]) problems.push(`"${field}" in "## ${TIER_1}" is empty`);
  }
}
const howTo = section('How to test locally');
if (howTo) {
  const ownSteps = DEFAULT_STEPS.reduce((text, line) => text.replace(line, ''), howTo).trim();
  if (ownSteps === '') problems.push('"How to test locally" has only the default npm ci / npm run gates: add the steps that show this change working');
}

if (problems.length > 0) {
  fail(`PR description doesn't follow .github/pull_request_template.md:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
}
pass(`PR description has ${REQUIRED.join(', ')}${code ? '' : ' (docs-only change: Tier 1 section not needed)'}`);
