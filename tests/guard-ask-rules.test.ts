// The agent guard's third answer, "ask": Claude Code stops and asks the human before the action runs.
// For actions that are sometimes right but need a person's yes: changing QA Guild files (including the
// guard itself), publishing anything, and installing a package nobody has approved yet.
// Two sides of every rule, as in tests/command-guard.test.ts: what asks, and its safe look-alike that runs freely.
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { checkCommand, checkFileAccess, hookAnswer, type Project } from '../.claude/hooks/command-guard';

// What this repo has installed, as the hook reads it from package.json and node_modules/.bin.
const PROJECT: Project = {
  dependencies: ['vitest', 'fast-check', '@playwright/test', '@stryker-mutator/core', 'eslint'],
  commands: ['vitest', 'playwright', 'stryker', 'eslint', 'tsc'],
};
const ROOT = '/Users/someone/Code/quality-golden-path';

// [command, the rule that asks]
const askedCommands: Array<[string, string]> = [
  // guild-file: shell commands that change a QA Guild file
  ["sed -i '' 's/80/70/' quality.yml", 'guild-file'],
  ['sed -i.bak s/a/b/ CODEOWNERS', 'guild-file'],
  ['echo "- new rule" >> AGENTS.md', 'guild-file'],
  ['echo "x" > risks.yml', 'guild-file'],
  ['echo ok >.github/CODEOWNERS', 'guild-file'],
  ['cat notes.md | tee CLAUDE.md', 'guild-file'],
  ['mv draft.yml .github/workflows/quality.yml', 'guild-file'],
  ['cp /tmp/settings.json .claude/settings.json', 'guild-file'],
  ['rm .claude/hooks/command-guard.ts', 'guild-file'], // the guard guards itself
  ['echo "x" > "quality.yml"', 'guild-file'], // quotes around the file
  ['cp /tmp/quality.yml .', 'guild-file'], // copied into the folder, onto the file of that name
  ['cp /tmp/a.md /tmp/quality.yml .', 'guild-file'],
  ['mv /tmp/quality.yml .', 'guild-file'],
  ['rm -r .github', 'guild-file'], // the whole folder
  ['rm .claude/skills/writing-tests/SKILL.md', 'guild-file'],
  ['git checkout main quality.yml', 'guild-file'],
  [`echo "x" > ${ROOT}/quality.yml`, 'guild-file'],
  // publish: anything that becomes public or changes the GitHub repo
  ['gh release create v1.0-case-study --notes "Case study"', 'publish'],
  ['gh release upload v1.0-case-study checks.png', 'publish'],
  ['gh release delete v0.9 --yes', 'publish'],
  ['git push origin v1.0-case-study', 'publish'], // a tag: it was allowed before this rule
  ['git push --tags', 'publish'],
  ['git push origin refs/tags/v1.0', 'publish'],
  ['git push --follow-tags', 'publish'],
  ['git push origin tag nightly', 'publish'],
  ['git push origin 1.0.0', 'publish'],
  ['git push origin :v1.0', 'publish'], // deletes the tag on GitHub
  ['git push origin 10.0.0', 'publish'],
  ['git push --mirror', 'publish'],
  ['npm publish', 'publish'],
  ['npm unpublish pkg@1.0.0', 'publish'],
  ['pnpm publish', 'publish'],
  ['yarn publish', 'publish'],
  ['gh repo edit --visibility private', 'publish'],
  ['gh repo rename quality-path', 'publish'],
  ['gh issue create --title "Flaky test"', 'publish'],
  ['gh issue comment 12 --body "Fixed"', 'publish'],
  ['gh issue close 12', 'publish'],
  ['gh api -X POST repos/o/r/issues', 'publish'],
  ['gh api --method DELETE repos/o/r/git/refs/tags/v1', 'publish'],
  ['gh api repos/o/r/issues -f title=x', 'publish'], // fields make gh api send a POST
  ['gh api repos/o/r/issues --input body.json', 'publish'],
  ['gh api -XPATCH repos/o/r', 'publish'],
  ['gh api --method=put repos/o/r/topics', 'publish'],
  // npm-new-package: a package nobody has approved runs its install scripts on this laptop
  ['npm install left-pad-plus', 'npm-new-package'],
  ['npm i -D fastcheck-money', 'npm-new-package'],
  ['npm add some-new-package@1.2.3', 'npm-new-package'],
  ['npm install @made-up/helpers', 'npm-new-package'],
  ['npm i -g some-cli', 'npm-new-package'],
  ['npm install https://example.com/pkg.tgz', 'npm-new-package'],
  ['npm install vitest left-pad-plus', 'npm-new-package'], // one known package doesn't make the other known
  ['pnpm add something-new', 'npm-new-package'],
  ['yarn add something-new', 'npm-new-package'],
  ['npx some-unknown-tool', 'npm-new-package'],
  ['npx -y create-something', 'npm-new-package'],
  ['npm exec some-unknown-tool', 'npm-new-package'],
  ['pnpm dlx some-unknown-tool', 'npm-new-package'],
  ['cd src && npm install made-up', 'npm-new-package'],
  ['npm install vitest@npm:made-up', 'npm-new-package'], // an alias: a known name for another package
  ['npx -p made-up vitest', 'npm-new-package'], // -p names the package, vitest only the command
  ['npx --package=made-up vitest', 'npm-new-package'],
  ['npx -p vitest -p made-up vitest', 'npm-new-package'],
  ['npx --package vitest --package made-up vitest', 'npm-new-package'],
  ['npm x made-up', 'npm-new-package'],
  ['yarn dlx made-up', 'npm-new-package'],
  ['npm create vitest', 'npm-new-package'], // create-vitest is not vitest
  ['npm create made-up', 'npm-new-package'], // downloads and runs create-made-up
  ['npm init made-up', 'npm-new-package'],
];

// [tool, file path, the rule that asks]: Claude Code's own file tools, which never pass through the shell.
const askedFiles: Array<[string, string, string]> = [
  ['Edit', 'quality.yml', 'guild-file'],
  ['Edit', './quality.yml', 'guild-file'],
  ['Write', `${ROOT}/risks.yml`, 'guild-file'],
  ['MultiEdit', 'AGENTS.md', 'guild-file'],
  ['Edit', 'CLAUDE.md', 'guild-file'],
  ['Edit', 'CODEOWNERS', 'guild-file'],
  ['Edit', `${ROOT}/.github/CODEOWNERS`, 'guild-file'],
  ['Write', '.github/workflows/quality.yml', 'guild-file'],
  ['Write', '.claude/settings.json', 'guild-file'],
  ['Edit', `${ROOT}/.claude/hooks/command-guard.ts`, 'guild-file'], // the guard guards itself
  ['NotebookEdit', '.github/notes.ipynb', 'guild-file'],
  ['Edit', '.claude/skills/writing-tests/SKILL.md', 'guild-file'],
  ['Edit', 'docs/../quality.yml', 'guild-file'],
  ['Edit', 'agents.md', 'guild-file'], // the same file on a Mac, where case doesn't count
  ['Edit', '.claude/worktrees/fix-a/quality.yml', 'guild-file'], // a worktree's own copy
];

// Safe look-alikes: commands that must run without asking. Each differs from a row above in the one thing that matters.
const allowedCommands: string[] = [
  // guild-file: reading a QA Guild file changes nothing
  'cat quality.yml',
  "sed -n '1,5p' quality.yml", // no -i: prints, doesn't edit
  'git diff AGENTS.md',
  'grep -rn "mutation" .github/ 2>/dev/null', // the redirect goes to /dev/null, not to a Guild file
  'git diff AGENTS.md > /tmp/agents.diff', // reads the Guild file, writes another one
  'cp quality.yml /tmp/quality-copy.yml', // copies a Guild file out, not over
  // guild-file: a name like a Guild file's, or only a mention of one
  'echo "x" > docs/quality.yml.md',
  'rm /tmp/risks.yml.bak',
  'echo "see AGENTS.md" > notes.txt',
  // publish: looking, or staying on this laptop
  'gh release view v1.0-case-study',
  'gh release list',
  'gh release download v1.0-case-study',
  'gh release verify v1.0-case-study',
  'gh repo view',
  'gh repo list',
  'gh repo clone o/r',
  'gh repo set-default o/r',
  'gh issue --help',
  'gh issue status',
  'gh issue list',
  'gh issue view 12',
  'gh api repos/o/r/issues', // no method and no fields: a GET
  'gh api --method GET repos/o/r/issues -f state=open', // an explicit GET stays a GET, fields included
  'git tag v1.1', // a tag is public only once it is pushed
  'git commit -m "docs: when to run npm publish"', // only talks about publishing
  // publish: the normal workflow
  'git push',
  'git push -u origin feat/guard-ask-rules',
  'git push origin fix/v1.0-notes', // a branch with a version in its name, not a tag
  'gh pr create --title "feat: ask rules" --body-file body.md',
  // npm-new-package: nothing new to approve
  'npm ci',
  'npm install', // installs what package.json already lists
  'npm install --ignore-scripts', // a flag is not a package
  'npm install > /tmp/install.log 2>&1', // neither is a log file
  'npm init', // asks questions, downloads nothing
  'npm install -D vitest',
  'npm i -D @playwright/test@1.66.0', // a known package with a scope and a version
  'npm run gates',
  'npx vitest run',
  'npx playwright install chromium', // playwright is installed; chromium is its argument, not a package
  'npx stryker run',
  'npx tsc -p tsconfig.json', // after the command, -p belongs to tsc
  'npm exec vitest run',
  'npx -p vitest some-command', // the package is known, whatever its command is called
  'npx --package=vitest some-command',
  'pnpm exec some-command', // pnpm exec runs only what is installed
];

// Safe look-alikes for files: [tool, file path] that must not ask.
const allowedFiles: Array<[string, string]> = [
  // reading a QA Guild file changes nothing
  ['Read', 'quality.yml'],
  ['Read', `${ROOT}/AGENTS.md`],
  ['Read', '.claude/hooks/command-guard.ts'],
  // a name like a Guild file's
  ['Edit', 'docs/quality-notes.md'],
  ['Write', 'tests/risks.test.ts'],
  ['Edit', 'my.github/notes.md'],
  ['Write', `${ROOT}/docs/claude-settings.json`],
  ['Edit', '/Users/someone/Code/another-repo/quality.yml'],
  ['Edit', '.claude/worktrees/fix-a/src/transfer-limit.ts'], // everyday work in a worktree
  // everyday work
  ['Edit', 'src/transfer-limit.ts'],
  ['Edit', `${ROOT}/README.md`],
  ['MultiEdit', 'tests/command-guard.test.ts'],
  ['NotebookEdit', 'docs/notes.ipynb'],
];

describe('Agent guard asks first: QA Guild files, publishing, new packages', () => {
  it.each(askedCommands)('asks before %s (%s), saying why and what to do instead', (command, rule) => {
    expect(checkCommand(command, 'feat/x', PROJECT, ROOT)).toMatchObject({
      decision: 'ask',
      rule,
      reason: expect.stringMatching(/\w{3}/),
      instead: expect.stringMatching(/\w{3}/),
    });
  });

  it.each(askedFiles)('asks before %s of %s (%s)', (tool, path, rule) => {
    expect(checkFileAccess(tool, path, ROOT)).toMatchObject({
      decision: 'ask',
      rule,
      reason: expect.stringMatching(/\w{3}/),
      instead: expect.stringMatching(/\w{3}/),
    });
  });

  it('knows the home folder written as ~', () => {
    expect(checkCommand('echo x > ~/repo/quality.yml', 'feat/x', PROJECT, `${homedir()}/repo`)).toMatchObject({ rule: 'guild-file' });
  });

  it('asks when the hook could not read what the project has installed', () => {
    expect(checkCommand('npm install vitest', 'feat/x')).toMatchObject({ decision: 'ask', rule: 'npm-new-package' });
  });

  it('blocks rather than asks when one part of a command is destructive', () => {
    expect(checkCommand('npm install made-up && git reset --hard', 'feat/x', PROJECT)).toMatchObject({
      decision: 'block',
      rule: 'git-reset-hard',
    });
  });
});

describe('Agent guard asks first: safe look-alikes run freely', () => {
  it.each(allowedCommands)('allows %s', (command) => {
    expect(checkCommand(command, 'feat/x', PROJECT, ROOT)).toEqual({ decision: 'allow' });
  });

  it.each(allowedFiles)('allows %s of %s', (tool, path) => {
    expect(checkFileAccess(tool, path, ROOT)).toEqual({ decision: 'allow' });
  });
});

describe("Agent guard asks first: the hook's answer to Claude Code", () => {
  const fileCall = (tool: string, path: string) => JSON.stringify({ tool_name: tool, tool_input: { file_path: path } });
  const askJson = (rule: string) => ({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask',
      permissionDecisionReason: expect.stringMatching(new RegExp(`^${rule}: \\w.* Instead: \\w`)),
    },
  });

  it('asks with exit code 0 and a JSON answer on stdout, for a file tool', () => {
    const answer = hookAnswer(fileCall('Write', `${ROOT}/quality.yml`), 'feat/x', { root: ROOT });
    expect(answer).toMatchObject({ exitCode: 0, stderr: '' });
    expect(JSON.parse(answer.stdout ?? '')).toEqual(askJson('guild-file'));
  });

  it('asks the same way for a shell command', () => {
    const call = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'npx some-unknown-tool' } });
    const answer = hookAnswer(call, 'feat/x', { project: PROJECT });
    expect(answer).toMatchObject({ exitCode: 0, stderr: '' });
    expect(JSON.parse(answer.stdout ?? '')).toEqual(askJson('npm-new-package'));
  });

  it('asks for a notebook, whose path has its own field', () => {
    const call = JSON.stringify({ tool_name: 'NotebookEdit', tool_input: { notebook_path: `${ROOT}/.github/notes.ipynb` } });
    expect(JSON.parse(hookAnswer(call, 'feat/x', { root: ROOT }).stdout ?? '')).toEqual(askJson('guild-file'));
  });

  // The whole hook, run the way Claude Code runs it, reading this repo's own package.json and node_modules/.bin.
  const runHook = (call: object) =>
    execFileSync('node', ['.claude/hooks/command-guard.ts'], {
      input: JSON.stringify(call),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: process.cwd() },
    });

  it('asks, run as Claude Code runs it', () => {
    const stdout = runHook({ tool_name: 'Edit', tool_input: { file_path: `${process.cwd()}/quality.yml` } });
    expect(JSON.parse(stdout)).toEqual(askJson('guild-file'));
  });

  it.each(['npm install -D vitest', 'npx tsc --noEmit'])('knows what this repo has installed: %s runs silently', (command) => {
    expect(runHook({ tool_name: 'Bash', tool_input: { command } })).toBe('');
  });

  it('lets reading a QA Guild file through silently', () => {
    expect(hookAnswer(fileCall('Read', `${ROOT}/quality.yml`), 'feat/x', { root: ROOT })).toEqual({ exitCode: 0, stderr: '' });
  });

  it.each(['{"tool_name":"Edit","tool_input":{}}', '{"tool_name":"Edit","tool_input":{"file_path":42}}'])(
    'never breaks the session on a file call without a usable path %j',
    (raw) => {
      expect(hookAnswer(raw, 'feat/x', { root: ROOT })).toEqual({ exitCode: 0, stderr: '' });
    },
  );
});
