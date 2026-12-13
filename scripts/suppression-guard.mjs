// Suppression guard: fails a PR that adds a comment switching a check off, unless the description records
// why and who approved it. The approval itself is a code owner's review on GitHub; the description line records why.
// Run: npm run check:suppressions   (compares your branch, including uncommitted changes, with origin/main)
//
// An agent stuck on a red lint, type or mutation result can make it green with one comment instead of
// a fix. This check reads the comments in the changed code files and finds the ones that start with a
// suppression directive: eslint-disable (and its -line, -next-line forms), biome-ignore, the two
// TypeScript ones (@ts-ignore, @ts-expect-error) and Stryker disable. A directive that wasn't there where
// this branch left the base fails, unless the description has a line
// "Suppression added: <what>: <why>, approved by <name>", with both <what> and <why> written out. The same words in a string, a regex, a Markdown
// file or the middle of a comment's prose switch nothing off, so they don't count. In CI, <name> must be a
// code owner (a user in the base branch's .github/CODEOWNERS) with an APPROVED review on the PR
// (scripts/review-approval.mjs); locally neither is checked.
// Directives are compared by their text: one moved within or between files passes, one changed or
// widened (a next-line rule to a whole-file disable) counts as removed plus added, so it fails.

import { existsSync, readFileSync } from 'node:fs';
import { WARN_CODE, c, fail, git, pass } from './lib.mjs';
import { checkApprover } from './review-approval.mjs';

const LINE = 'Suppression added: <what>: <why>, approved by <name>';
const CODE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
// The directive a comment starts with, after "//", "/*" or "/**" and spaces.
const DIRECTIVE = /^\s*\**\s*(eslint-disable|biome-ignore|@ts-ignore|@ts-expect-error|Stryker disable)\b/;

// Each comment in a JS/TS source: its text and line. Strings, templates and regex literals are skipped,
// so a comment marker inside them isn't a comment.
function comments(src) {
  const found = [];
  let i = 0;
  let last = ''; // the last code character, to tell a regex literal from a division
  const lineAt = (at) => src.slice(0, at).split('\n').length;
  const skipLiteral = (close) => {
    let depth = 0; // "${" nesting inside a template; nested code is read loosely, which is enough here
    while (i < src.length) {
      const ch = src[i];
      if (ch === '\\') i += 2;
      else if (close === '`' && ch === '$' && src[i + 1] === '{') {
        depth++;
        i += 2;
      } else if (close === '`' && depth > 0 && ch === '}') {
        depth--;
        i++;
      } else if (ch === close && depth === 0) return void i++;
      else if (close !== '`' && ch === '\n') return;
      else i++;
    }
  };
  while (i < src.length) {
    const ch = src[i];
    if (ch === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
      const block = src[i + 1] === '*';
      const end = block ? src.indexOf('*/', i + 2) : src.indexOf('\n', i);
      const stop = end === -1 ? src.length : end;
      found.push({ text: src.slice(i + 2, stop), line: lineAt(i) });
      i = block && end !== -1 ? stop + 2 : stop;
    } else if (ch === "'" || ch === '"' || ch === '`' || (ch === '/' && /^$|[(,=:[!&|?{};+\-*%<>~^]/.test(last))) {
      i++;
      skipLiteral(ch);
      last = ch;
    } else {
      if (!/\s/.test(ch)) last = ch;
      i++;
    }
  }
  return found;
}

// The suppressions in one file: [{ kind, text, line }]. The text is the whole directive, spaces trimmed,
// so widening one (a next-line rule to a whole-file disable) counts as one removed and one added.
const suppressions = (src) =>
  comments(src).flatMap(({ text, line }) => {
    const kind = DIRECTIVE.exec(text)?.[1];
    return kind ? [{ kind, text: text.replace(/^[\s*]+|[\s*]+$/g, '').replace(/\s+/g, ' '), line }] : [];
  });

// The base: where this branch left the base branch, so other people's merges don't count.
const base = process.env.BASE_REF ?? 'origin/main';
const mergeBase = git('merge-base', base, 'HEAD');
const readBase = (file) => (git('ls-tree', '--name-only', mergeBase, '--', file) ? git('show', `${mergeBase}:${file}`) : '');
// Now: the files on disk, so locally uncommitted and new files count too.
const readNow = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

// Every path that differs from the merge base, deleted and renamed ones included, so a suppression
// moved to another file is found on both sides; plus new files git doesn't track yet.
const files = [
  ...new Set([
    ...git('diff', '--name-only', '--no-renames', mergeBase).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ]),
].filter((file) => file && CODE_FILE.test(file));

// Directives on the base, by text; each one found now uses one up, and what is left over is new.
const left = new Map();
for (const { text } of files.flatMap((file) => suppressions(readBase(file)))) left.set(text, (left.get(text) ?? 0) + 1);
const added = files
  .flatMap((file) => suppressions(readNow(file)).map((found) => ({ ...found, file })))
  .filter(({ text }) => {
    const n = left.get(text) ?? 0;
    left.set(text, n - 1);
    return n <= 0;
  });
if (added.length === 0) {
  pass(`${files.length} changed code files: no suppression comments added compared with ${base}`);
  process.exit(0);
}

const where = added.map(({ file, line, text }) => `\n    - ${file}:${line} ${text}`).join('');
const what = `compared with ${base}: ${added.length} new.${where}`;
const who = 'A code owner approves it in a GitHub review; the line in the description records who and why';
// The PR description, in CI only. Locally there is no description yet.
const body = process.env.PR_BODY;
// An approval names what is switched off, then after ": " why, then who approved it. A line without a
// reason ("Suppression added: src/a.ts, approved by ksycz") approves nothing: the why is what the reviewer reads.
const hasWords = (text) => /[\p{L}\p{N}]/u.test(text);
const approval = [...(body ?? '').matchAll(/^\s*Suppression added:\s*(.*?),\s*approved by\s+(\S.*)$/gim)]
  .map((m) => ({ line: m[0].trim(), parts: /^(.*?):(?:\s+|$)(.*)$/.exec(m[1]) }))
  .find(({ parts }) => parts && hasWords(parts[1]) && hasWords(parts[2]))
  ?.line.replace(/^Suppression added:\s*/i, '');

if (approval) {
  // In CI the named login must be a code owner and have approved the PR on GitHub; locally neither is checked
  // (scripts/review-approval.mjs).
  const { ok, note } = await checkApprover(approval);
  if (!ok) fail(`Suppression comments added ${what}\n  The description says "${approval}", but: ${note}\n  ${who}.`);
  console.log(`${c.amber('!')} Suppression comments added ${what}\n  Approved in the description: "${approval}". ${note} ${who}.`);
  process.exit(WARN_CODE);
}
if (body !== undefined) {
  fail(`Suppression comments added ${what}\n  Fix what the check found instead, or ask a person to approve it. ${who}:\n  ${LINE}`);
}
console.log(`${c.amber('!')} Suppression comments added ${what}\n  CI will fail unless the PR description has a line "${LINE}". ${who}.`);
process.exit(WARN_CODE);
