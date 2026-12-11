// Gate selector: decides which gates a change needs, from the files it touches.
// Run: node scripts/changes.mjs  (CI runs it first and passes the answer to the other jobs)
//
// It looks at the files, never at the PR title, because an agent can label a code change "docs:".

import { appendFileSync } from 'node:fs';
import { changedFiles, isCodeChange, isDocs } from './lib.mjs';

// Run every gate unless every changed file is documentation (lib.mjs says which files are).
const files = changedFiles();
const code = isCodeChange(files);

console.log(`Changed files (${files.length}):\n${files.map((f) => `  ${isDocs(f) ? 'docs' : 'code'}  ${f}`).join('\n')}`);
console.log(code ? '→ code change: all gates run' : '→ docs-only change: heavy gates skipped');

// In GitHub Actions, writing "code=true" to this file makes it an output other jobs can read.
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `code=${code}\n`);
