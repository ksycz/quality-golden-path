// Suppression guard: fails a PR that adds a comment switching a check off, unless the description records
// why and who approved it. The approval itself is a code owner's review on GitHub; the description line records why.
// Run: npm run check:suppressions   (compares your branch, including uncommitted changes, with origin/main)
//
// An agent stuck on a red lint, type or mutation result can make it green with one comment instead of
// a fix. This check reads the comments in the changed code files and counts the ones that start with a
// suppression directive: eslint-disable (and its -line, -next-line forms), biome-ignore, the two
// TypeScript ones (@ts-ignore, @ts-expect-error) and Stryker disable. More of a kind than where this branch left the base fails, unless
// the description has a line "Suppression added: <what and why>, approved by <name>". The same words in
// a string, a regex, a Markdown file or the middle of a comment's prose switch nothing off, so they don't count.
// A suppression moved within or between changed files keeps the count, so it passes.

import { existsSync, readFileSync } from 'node:fs';
import { WARN_CODE, c, changedFilesWithLocal, fail, git, pass } from './lib.mjs';

const LINE = 'Suppression added: <what and why>, approved by <name>';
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

// The suppressions in one file: [{ kind, line }].
const suppressions = (src) =>
  comments(src).flatMap(({ text, line }) => {
    const kind = DIRECTIVE.exec(text)?.[1];
    return kind ? [{ kind, line }] : [];
  });

// The base: where this branch left the base branch, so other people's merges don't count.
const base = process.env.BASE_REF ?? 'origin/main';
const mergeBase = git('merge-base', base, 'HEAD');
const readBase = (file) => (git('ls-tree', '--name-only', mergeBase, '--', file) ? git('show', `${mergeBase}:${file}`) : '');
// Now: the files on disk, so locally uncommitted and new files count too.
const readNow = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

const files = changedFilesWithLocal(base).filter((file) => CODE_FILE.test(file));
const count = (list) => list.reduce((all, { kind }) => all.set(kind, (all.get(kind) ?? 0) + 1), new Map());
const before = count(files.flatMap((file) => suppressions(readBase(file))));
const nowList = files.flatMap((file) => suppressions(readNow(file)).map((found) => ({ ...found, file })));
const now = count(nowList);

const added = [...now].filter(([kind, n]) => n > (before.get(kind) ?? 0));
if (added.length === 0) {
  pass(`${files.length} changed code files: no suppression comments added compared with ${base}`);
  process.exit(0);
}

const kinds = added.map(([kind, n]) => `${kind} ${before.get(kind) ?? 0} → ${n}`).join(', ');
const where = nowList
  .filter(({ kind }) => added.some(([k]) => k === kind))
  .map(({ file, line, kind }) => `\n    - ${file}:${line} ${kind}`)
  .join('');
const what = `compared with ${base}: ${kinds}.\n  In the changed files:${where}`;
const who = 'A code owner approves it in a GitHub review; the line in the description records who and why';
// The PR description, in CI only. Locally there is no description yet.
const body = process.env.PR_BODY;
const approval = body?.match(/^\s*Suppression added:\s*(\S.*\bapproved by\s+\S.*)$/im)?.[1];

if (approval) {
  console.log(`${c.amber('!')} Suppression comments added ${what}\n  Approved in the description: "${approval}". ${who}.`);
  process.exit(WARN_CODE);
}
if (body !== undefined) {
  fail(`Suppression comments added ${what}\n  Fix what the check found instead, or ask a person to approve it. ${who}:\n  ${LINE}`);
}
console.log(`${c.amber('!')} Suppression comments added ${what}\n  CI will fail unless the PR description has a line "${LINE}". ${who}.`);
process.exit(WARN_CODE);
