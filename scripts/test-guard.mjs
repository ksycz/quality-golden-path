// Test guard: fails a PR that removes a test or an assertion, or skips one, unless the description records why and who approved it.
// The approval itself is a code owner's review on GitHub; the description line records why.
// Run: npm run check:tests   (compares your branch, including uncommitted changes, with origin/main)
//
// An agent stuck on a red test can make it green by deleting, loosening or skipping it. The mutation gate
// mutates only changed source files, so a PR that touches only tests never reaches it. This check reads,
// in the files of tests/, e2e/ and smoke/ that the runners load (vitest.config.ts, playwright.config.ts):
// each test by full title, expect() assertions, and calls that skip, focus or expect a failure, with
// comments ignored. A test title gone from the base (a rename counts as removed plus added), fewer
// assertions or more skips fails, unless the description has a line "Test removed: <what and why>,
// approved by <name>". That line records why; the approval itself is a code owner's GitHub review, as
// tests/, e2e/, smoke/ and the runner configs are in .github/CODEOWNERS. In CI, <name> must be a GitHub login
// with an APPROVED review on the PR (scripts/review-approval.mjs); locally it isn't checked, and the output
// says so. Moving a test to another file is fine.
// It counts, it doesn't read: a loosened assertion (toBe to toBeDefined) is for mutation testing and the reviewer.

import { existsSync, readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { WARN_CODE, c, fail, git, pass } from './lib.mjs';
import { approverIn, fetchReviews, hasApproved } from './review-approval.mjs';

const DIRS = ['tests', 'e2e', 'smoke'];
const LINE = 'Test removed: <what and why>, approved by <name>';
const VITEST = 'vitest.config.ts';
const PLAYWRIGHT = 'playwright.config.ts';
// The runners' own default file patterns, for a config that doesn't set one.
const DEFAULT_MATCH = ['**/*.{test,spec}.{ts,tsx,js,jsx,mts,mjs,cts,cjs}'];
// Settings that choose tests in ways this check doesn't read, so it can't say what runs.
const UNREAD = { [VITEST]: /\b(?:projects|workspace|dir|root|testNamePattern)\s*:/, [PLAYWRIGHT]: /\b(?:grep|grepInvert)\s*:/ };

// expect(…) and Playwright's expect.soft(…).
const ASSERTION = /\bexpect(?:\.soft)?\s*\(/g;
// A call to the test API: describe, it, test, the older x/f forms, then a chain like .concurrent.skip.
const CALL = /(?<![\w$.])(?:describe|it|test|xit|xtest|xdescribe|fit|fdescribe)\b/g;
// Chain members that stop a test or suite running, focus it (so the rest don't run), or expect it to fail.
// Vitest: skip, only, todo, fails, skipIf, runIf. Playwright: skip, only, fixme, fail.
const SKIP = new Set(['skip', 'only', 'todo', 'fails', 'skipIf', 'runIf', 'fixme', 'fail']);
// Chain members that take their own argument before the test's: it.each([…])('…', fn), it.skipIf(x)('…', fn).
const TAKES_ARG = new Set(['each', 'for', 'skipIf', 'runIf']);
// Chain members a test declaration may have. Anything else (test.step, test.use, test.beforeEach) isn't a test.
const TEST_CHAIN = new Set([...SKIP, ...TAKES_ARG, 'concurrent', 'sequential']);
// The same switches as options, it('…', { skip: true }, fn), and a skip from inside the test, context.skip().
const SKIP_OPTION = /\b(?:skip|only|todo|fails)\s*:\s*(?!false\b)/;
// From inside a test: Vitest's context.skip() or a skip() taken from it, Playwright's testInfo.skip/fixme/fail().
const SKIP_INSIDE = /(?<![\w$.])(?:(?!(?:it|test|describe|step|assert|expect)\b)[\w$]+\.(?:skip|fixme|fail)|skip)\s*\(/g;
const X_OR_F = /^[xf]/;

// The source with comments blanked out, and the text inside strings, templates and regex literals too,
// so only code is left. Same length and line breaks as the source, so a position in one is a position
// in the other. A test commented out doesn't run, so it doesn't count.
function codeOnly(src) {
  const out = src.split('');
  const blank = (from, to) => {
    for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  const open = []; // for each "${" inside a template: the brace depth that closes it
  let depth = 0;
  let i = 0;
  let last = ''; // the last code character, to tell a regex literal from a division
  // The text of a string, template or regex up to its closing character, or to "${" in a template.
  const literal = (close) => {
    const start = i;
    while (i < src.length && src[i] !== close) {
      if (src[i] === '\\') i++;
      else if (close === '`' && src[i] === '$' && src[i + 1] === '{') {
        blank(start, i);
        i += 2;
        open.push(++depth);
        return;
      } else if (close !== '`' && src[i] === '\n') break;
      i++;
    }
    blank(start, i);
    i++;
  };
  while (i < src.length) {
    const ch = src[i];
    const comment = ch === '/' && (src[i + 1] === '/' || src[i + 1] === '*');
    if (comment) {
      const end = src[i + 1] === '/' ? src.indexOf('\n', i) : src.indexOf('*/', i + 2) + 2;
      const stop = end < i ? src.length : end;
      blank(i, stop);
      i = stop;
    } else if (ch === "'" || ch === '"' || ch === '`' || (ch === '/' && /^$|[(,=:[!&|?{};+\-*%<>~^]/.test(last))) {
      i++;
      literal(ch);
      last = ch;
    } else if (ch === '}' && open.at(-1) === depth) {
      open.pop();
      depth--;
      i++;
      literal('`');
      last = '`';
    } else {
      if (ch === '{') depth++;
      if (ch === '}') depth--;
      if (!/\s/.test(ch)) last = ch;
      i++;
    }
  }
  return out.join('');
}

// Index just past the bracket group that opens at `at` ("(", "[", "{" or a template), in code-only text.
function closing(code, at) {
  const template = code[at] === '`';
  let depth = 0;
  for (let k = at + (template ? 1 : 0); k < code.length; k++) {
    if (template && code[k] === '`') return k + 1;
    if (template && code[k] === '$' && code[k + 1] === '{') k = closing(code, k + 1) - 1;
    else if (!template && code[k] === '`') k = closing(code, k) - 1;
    else if (template) continue;
    else if ('([{'.includes(code[k])) depth++;
    else if (')]}'.includes(code[k]) && --depth === 0) return k + 1;
  }
  return code.length;
}

// The top-level arguments of the call whose "(" is at `at`: [start, end] of each.
function args(code, at) {
  const end = closing(code, at) - 1;
  const found = [];
  let start = at + 1;
  for (let k = start; k <= end; k++) {
    if ('([{`'.includes(code[k])) k = closing(code, k) - 1;
    else if (code[k] === ',' || k === end) {
      if (code.slice(start, k).trim()) found.push([start, k]);
      start = k + 1;
    }
  }
  return found;
}

// Every describe/it/test call in one file: its chain, where its "(" is, and its arguments.
function calls(code) {
  const found = [];
  for (const match of code.matchAll(CALL)) {
    const chain = [match[0]];
    let at = match.index + match[0].length;
    let pending = false; // a member that takes its own argument first, like .each or .skipIf
    for (;;) {
      while (/\s/.test(code[at])) at++;
      const member = code[at] === '.' && /^\.\s*([\w$]+)/.exec(code.slice(at));
      if (member) {
        chain.push(member[1]);
        pending = TAKES_ARG.has(member[1]);
        at += member[0].length;
      } else if (pending && (code[at] === '(' || code[at] === '`')) {
        at = closing(code, at);
        pending = false;
      } else break;
    }
    if (code[at] === '(') found.push({ chain, open: at, args: args(code, at) });
  }
  return found;
}

// A call's title: the text of a plain string, otherwise its source as written (a template, a variable).
function title(src, [from, to]) {
  const text = src.slice(from, to).trim();
  return /^(['"`])[^]*\1$/.test(text) && !/\$\{/.test(text) ? text.slice(1, -1) : text;
}

// What one test file declares: the full title of each test case ("suite > test"), the expect() calls,
// and the calls that skip, focus or expect a failure.
function collect(src) {
  const code = codeOnly(src);
  const found = calls(code);
  const suites = found
    .filter(({ chain }) => (/describe$/.test(chain[0]) || chain.includes('describe')) && !chain.includes('configure'))
    .map(({ open, args: list }) => ({ open, end: closing(code, open), title: list[0] ? title(src, list[0]) : '' }));
  const tests = [];
  let skipped = 0;
  for (const { chain, open, args: list } of found) {
    const members = chain.slice(1);
    const skips = X_OR_F.test(chain[0]) || members.some((m) => SKIP.has(m));
    const options = list.slice(1).some(([from, to]) => code[from + code.slice(from).search(/\S/)] === '{' && SKIP_OPTION.test(code.slice(from, to)));
    if (skips || options) skipped++;
    const quoted = list[0] && /^\s*['"`]/.test(code.slice(...list[0]));
    // test.skip() or test.skip(condition) inside a Playwright test is a skip, not a test of its own.
    const isTest = /^(?:it|test|xit|xtest|fit)$/.test(chain[0]) && members.every((m) => TEST_CHAIN.has(m)) && (quoted || !skips);
    if (!isTest) continue;
    const path = suites.filter((suite) => suite.open < open && open < suite.end && suite.title).map((suite) => suite.title);
    tests.push([...path, list[0] ? title(src, list[0]) : ''].join(' > '));
  }
  skipped += code.match(SKIP_INSIDE)?.length ?? 0;
  return { tests, assertions: code.match(ASSERTION)?.length ?? 0, skipped };
}

// All test files together: each test as "file > suite > test", and the totals.
function tally(files, read) {
  const all = { names: [], tests: 0, assertions: 0, skipped: 0 };
  for (const file of files) {
    const one = collect(read(file));
    all.names.push(...one.tests.map((name) => ({ file, name })));
    all.tests += one.tests.length;
    all.assertions += one.assertions;
    all.skipped += one.skipped;
  }
  return all;
}

// The file patterns a config sets under `key`, between `from` and `to`: one string or a list of strings.
// Anything else (a variable, a regex, a function call) can't be read without running the config.
function patterns(config, src, code, key, [from, to] = [0, code.length]) {
  const found = new RegExp(`(?<![\\w$.])${key}\\s*:\\s*`, 'g');
  const matches = [...code.slice(0, to).matchAll(found)].filter((m) => m.index >= from);
  if (matches.length > 1) throw new Error(`can't read which test files ${config} loads: it sets ${key} more than once`);
  const match = matches[0];
  if (!match) return undefined;
  const at = match.index + match[0].length;
  const quote = /['"]/.test(code[at]) ? code.indexOf(code[at], at + 1) + 1 : 0;
  const list = code[at] === '[' ? args(code, at) : [[at, quote || at + 1]];
  return list.map(([start, end]) => {
    const text = src.slice(start, end).trim();
    if (!/^(['"])[^'"]*\1$/.test(text)) throw new Error(`can't read which test files ${config} loads: its ${key} isn't plain text`);
    return text.slice(1, -1);
  });
}

const matchesAny = (file, globs) => globs.some((glob) => matchesGlob(file, glob));

// Which files the runners load, from their configs as `read` gives them: Vitest's include and exclude,
// and for each Playwright project its testDir, testMatch and testIgnore (matched as Playwright does,
// anywhere in the path). With no config at all, every file counts. A config it can't read throws.
function loads(read) {
  const configs = [VITEST, PLAYWRIGHT].filter((config) => read(config) !== undefined);
  if (configs.length === 0) return () => true;
  const runners = [];
  for (const config of configs) {
    const src = read(config);
    const code = codeOnly(src);
    const unread = code.match(UNREAD[config]);
    if (unread) throw new Error(`can't read which test files ${config} loads: it sets ${unread[0]}`);
    const get = (key, range) => patterns(config, src, code, key, range);
    if (config === VITEST) {
      const include = get('include') ?? DEFAULT_MATCH;
      const exclude = get('exclude') ?? [];
      runners.push((file) => matchesAny(file, include) && !matchesAny(file, exclude));
      continue;
    }
    const list = /(?<![\w$.])projects\s*:\s*\[/.exec(code);
    const open = list ? list.index + list[0].length - 1 : 0;
    const projects = list ? args(code, open) : [[0, code.length]];
    const end = list ? closing(code, open) : 0;
    const outside = code.slice(0, open) + ' '.repeat(end - open) + code.slice(end);
    const top = (key) => patterns(config, src, outside, key);
    const anywhere = (globs) => globs.map((glob) => (glob.startsWith('**/') ? glob : `**/${glob}`));
    for (const range of projects) {
      const dir = (get('testDir', range) ?? top('testDir') ?? ['.'])[0].replace(/^\.\/?|\/$/g, '');
      const match = anywhere(get('testMatch', range) ?? top('testMatch') ?? DEFAULT_MATCH);
      const ignore = anywhere(get('testIgnore', range) ?? top('testIgnore') ?? []);
      runners.push((file) => (!dir || file.startsWith(`${dir}/`)) && matchesAny(file, match) && !matchesAny(file, ignore));
    }
  }
  return (file) => runners.some((runs) => runs(file));
}

// The base: test files where this branch left the base branch, so other people's merges don't count.
const base = process.env.BASE_REF ?? 'origin/main';
const mergeBase = git('merge-base', base, 'HEAD');
const readBase = (file) => (git('ls-tree', '--name-only', mergeBase, '--', file) ? git('show', `${mergeBase}:${file}`) : undefined);
// Now: the files on disk, so locally uncommitted and new files count too.
const readNow = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : undefined);

// A runner config it can't read: on the base, every file counts; now, none does, so its tests show as gone.
// A config deleted since the base can't be read either: the runner would fall back to defaults no one reviewed.
const unread = [];
function loader(read, fallback) {
  try {
    return loads(read);
  } catch (error) {
    if (!fallback) unread.push(error.message);
    return () => fallback;
  }
}
const baseLoads = loader(readBase, true);
const nowLoads = loader((config) => {
  const text = readNow(config);
  if (text === undefined && readBase(config) !== undefined) throw new Error(`can't read which test files ${config} loads: it was deleted`);
  return text;
}, false);

const baseFiles = git('ls-tree', '-r', '--name-only', mergeBase, '--', ...DIRS).split('\n').filter(Boolean);
const before = tally(baseFiles.filter(baseLoads), readBase);
const nowFiles = git('ls-files', '--cached', '--others', '--exclude-standard', '--', ...DIRS)
  .split('\n')
  .filter((file) => file && existsSync(file) && nowLoads(file));
const now = tally(nowFiles, readNow);

// Tests on the base that are gone now, by full title. A test that moved to another file keeps its title,
// so it isn't gone; a renamed one is gone, and the new name is a new test.
const left = new Map();
for (const { name } of now.names) left.set(name, (left.get(name) ?? 0) + 1);
const gone = before.names.filter(({ name }) => {
  const n = left.get(name) ?? 0;
  left.set(name, n - 1);
  return n <= 0;
});

const summary = `${now.tests} test cases written, ${now.assertions} expect() calls, ${now.skipped} skipped or focused`;
const dropped = [
  now.tests < before.tests && `test cases ${before.tests} → ${now.tests}`,
  now.assertions < before.assertions && `expect() calls ${before.assertions} → ${now.assertions}`,
  now.skipped > before.skipped && `skipped or focused ${before.skipped} → ${now.skipped}`,
  gone.length > 0 && `${gone.length} test${gone.length === 1 ? '' : 's'} gone`,
  ...unread,
].filter(Boolean);

if (dropped.length === 0) {
  pass(`${summary}: nothing removed or skipped compared with ${base}`);
  process.exit(0);
}

const list = gone.map(({ file, name }) => `\n    - ${file} > ${name}`).join('');
const names = gone.length ? `\n  Gone, by file and full title. A renamed test counts as removed plus added:${list}` : '';
const what = `compared with ${base}: ${dropped.join(', ')}.${names}`;
const who = 'A code owner approves it in a GitHub review; the line in the description records who and why';
// The PR description, in CI only. Locally there is no description yet.
const body = process.env.PR_BODY;
const approval = body?.match(/^\s*Test removed:\s*(\S.*\bapproved by\s+\S.*)$/im)?.[1];

if (approval) {
  const name = approverIn(approval);
  // In CI the named login must have an APPROVED review on the PR. With no token or PR number there it fails:
  // the gate never falls back to trusting the name. On a laptop there are no reviews to read, so it only warns.
  if (process.env.GITHUB_ACTIONS === 'true') {
    const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository, PR_NUMBER: pr, GITHUB_API_URL: api } = process.env;
    if (!token || !repository || !pr) fail(`Tests weakened ${what}\n  CI can't read the PR's reviews: it needs GITHUB_TOKEN with pull-requests: read, GITHUB_REPOSITORY and PR_NUMBER.`);
    let reviews;
    try {
      reviews = await fetchReviews({ token, repository, pr, api });
    } catch (error) {
      fail(`Tests weakened ${what}\n  CI can't read the PR's reviews: ${error.message}.`);
    }
    if (!hasApproved(name, reviews)) {
      fail(`Tests weakened ${what}\n  The description says "${approval}", but ${name} has no approving review on this PR.\n  ${who}. After the review, re-run this check (or edit the description, which re-runs it).`);
    }
    console.log(`${c.amber('!')} Tests weakened ${what}\n  Approved in the description: "${approval}", and ${name} approved this PR on GitHub.`);
    process.exit(WARN_CODE);
  }
  console.log(`${c.amber('!')} Tests weakened ${what}\n  Approved in the description: "${approval}". The name is not checked against GitHub reviews here; in CI, ${name} must have approved the PR. ${who}.`);
  process.exit(WARN_CODE);
}
if (body !== undefined) {
  fail(`Tests weakened ${what}\n  Fix the code instead, or ask a person to approve it. ${who}:\n  ${LINE}`);
}
console.log(`${c.amber('!')} Tests weakened ${what}\n  CI will fail unless the PR description has a line "${LINE}". ${who}.`);
process.exit(WARN_CODE);
