// Agent command guard: a Claude Code PreToolUse hook that blocks destructive shell commands,
// and shell commands that change `requirements/`, before a coding agent runs them. Wired in .claude/settings.json; tested in tests/command-guard.test.ts.
//
// Why it lives in the repo: it is a team rule, so it is reviewed in pull requests, tested,
// and the same for everyone who clones the repo. Personal settings are none of those.
//
// How it answers Claude Code: exit code 0 lets the command run; exit code 2 blocks it, and
// what we write to stderr is shown to the agent, so it learns why and what to do instead.
//
// Every part of a compound command is checked (`cd src && git reset --hard`), because the
// dangerous part can be anywhere. The guard reads text, so it can block a little too much:
// a commit message that mentions `git reset --hard` is blocked too. That is accepted, since
// blocking one harmless command is cheaper than letting one destructive command through.
// It stops honest mistakes; CI gates and pull request review stay the real safety net.
//
// Requirements: .claude/settings.json denies the Edit and Write tools on `requirements/**`, but
// the shell could still change a requirement. The `requirements-protected` rule blocks the usual
// ways: a redirect (`>`, `>>`), `tee`, `sed -i`/`perl -i`, `cp`/`mv` onto it, `mv`/`rm`/`unlink`/
// `truncate` of it, and `git checkout`/`restore`/`rm`/`mv` of it. Reading stays allowed. Text
// matching can't see everything. These get through: a script or program that writes the file
// (`node fix.mjs`, `python -c …`); a path built in a variable (`d=requirements; echo x > $d/a.md`);
// a relative path after `cd requirements`; a wrapper in front of the writer (`sh -c '…'`, `xargs rm`,
// `env`, `command`); and writers it doesn't know (`find … -delete`, `dd of=…`, `install`, `rsync`).
// CODEOWNERS on `/requirements/` is the backstop: the owner reviews every change there.
//
// To add a rule: write its blocked command and its safe look-alike as test rows first,
// watch them fail, then add a function to RULES below.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export type Verdict =
  | { decision: 'allow' }
  | { decision: 'block' | 'ask'; rule: string; reason: string; instead: string };

interface Part {
  /** The words of one command, quotes removed, with leading `NAME=value` settings and `sudo` dropped. */
  words: string[];
  /** The command's text as written, for rules that read inside quoted text (SQL). */
  text: string;
}

type Rule = (part: Part, currentBranch: string) => Verdict | undefined;

const ALLOW: Verdict = { decision: 'allow' };
const PR_9_BRANCH = 'feat/single-transfer-max';
const PR_9 = '9';

const block = (rule: string, reason: string, instead: string): Verdict => ({ decision: 'block', rule, reason, instead });

/** Short flags may be grouped (`-fd`); long ones are matched whole. */
const hasFlag = (args: string[], short: string, long?: string) =>
  args.some((a) => (long !== undefined && a === long) || (/^-[A-Za-z]+$/.test(a) && a.slice(1).includes(short)));

const positional = (args: string[]) => args.filter((a) => !a.startsWith('-'));

/** `git -C <dir> -c key=value reset …` → ['reset', …]: the options before the subcommand change nothing we judge. */
function gitArgs(words: string[]): string[] | undefined {
  if (words[0] !== 'git') return undefined;
  const rest = words.slice(1);
  while (rest[0] === '-C' || rest[0] === '-c') rest.splice(0, 2);
  return rest;
}

/** A path inside the `requirements/` folder, or the folder itself: `requirements/a.md`, `./requirements`, `/x/requirements/`. */
const isRequirement = (path: string) => /(^|\/)requirements(\/|$)/.test(path.replace(/^['"]/, '')); // a redirect target keeps its quotes

/** Commands whose every path argument they change or remove. */
const CHANGES_EVERY_PATH = ['rm', 'unlink', 'truncate', 'tee', 'mv'];

/** Whether one command writes to, moves, copies onto, deletes or restores a requirement. */
function changesRequirement({ words, text }: Part): boolean {
  // A redirect target, attached or not: `> requirements/a.md`, `>>requirements/a.md`, `2>requirements/x`.
  if ([...text.matchAll(/>>?\s*(\S+)/g)].some(([, target]) => isRequirement(target ?? ''))) return true;
  const [command = '', ...args] = words;
  const paths = positional(args);
  if (CHANGES_EVERY_PATH.includes(command)) return paths.some(isRequirement);
  if (command === 'cp') return isRequirement(paths.at(-1) ?? '');
  const inPlace = hasFlag(args, 'i') || args.some((a) => /^(-i|--in-place)/.test(a)); // -i, -Ei, -pi, -i.bak, --in-place=.bak
  if ((command === 'sed' || command === 'perl') && inPlace) return paths.some(isRequirement);
  const [sub = '', ...gitRest] = gitArgs(words) ?? [];
  return ['checkout', 'restore', 'rm', 'mv'].includes(sub) && gitRest.some(isRequirement);
}

const RULES: Rule[] = [
  // First, so a requirement gets its own message even when another rule would block the command too.
  (part) => {
    if (changesRequirement(part)) {
      return block(
        'requirements-protected',
        'requirements are the oracle the tests encode; a requirement changes only in a pull request about that change, reviewed by its owner (AGENTS.md).',
        'read requirements freely; if one looks wrong, unclear or silent on a case, stop and ask the human.',
      );
    }
  },
  ({ words }) => {
    const [sub, ...args] = gitArgs(words) ?? [];
    if (sub === 'reset' && args.some((a) => ['--hard', '--merge', '--keep'].includes(a))) {
      return block('git-reset-hard', 'this throws away every uncommitted change.', 'commit or stash the work first, or ask the human to run it.');
    }
  },
  ({ words }, currentBranch) => {
    const [sub, ...args] = gitArgs(words) ?? [];
    if (sub !== 'push') return undefined;
    const targets = positional(args).slice(1); // the first one is the remote
    const forced = args.includes('--force') || hasFlag(args, 'f') || targets.some((t) => t.startsWith('+'));
    if (forced) {
      return block('git-force-push', 'a force push overwrites commits on GitHub, including other people\'s.', 'use `git push --force-with-lease`, which refuses if someone else pushed since.');
    }
    const names = (t: string) => t.replace(/^\+/, '').split(':').pop()?.replace(/^refs\/heads\//, '');
    const pushesTo = (branch: string) => targets.some((t) => names(t) === branch) || (targets.length === 0 && currentBranch === branch);
    if (pushesTo(PR_9_BRANCH)) {
      return block('pr-9-frozen', 'PR 9 is the case-study demo and stays exactly as presented; a push would re-run its checks.', 'leave PR 9 alone; try fixes in a separate folder, as the README says.');
    }
    if (pushesTo('main')) {
      return block('git-push-main', '`main` accepts changes only through a pull request.', 'push a branch and open a pull request.');
    }
  },
  ({ words }) => {
    const [sub, ...args] = gitArgs(words) ?? [];
    if (sub === 'clean' && hasFlag(args, 'f', '--force')) {
      return block('git-clean', 'this permanently deletes untracked files; they are not in git, so nothing can bring them back.', 'run `git clean -n` to see the list, then ask the human.');
    }
  },
  ({ words }) => {
    const [sub, ...args] = gitArgs(words) ?? [];
    const discards =
      (sub === 'checkout' && (args.includes('--') || args.includes('.'))) ||
      (sub === 'restore' && (!(args.includes('--staged') || hasFlag(args, 'S')) || args.includes('--worktree') || hasFlag(args, 'W')));
    if (discards) {
      return block('git-discard-changes', 'this throws away uncommitted edits to the files named.', 'commit or stash first; to unstage only, use `git restore --staged`.');
    }
  },
  ({ words }) => {
    const [sub, ...args] = gitArgs(words) ?? [];
    if (sub === 'branch' && hasFlag(args, 'D')) {
      return block('git-branch-force-delete', '`-D` deletes a branch even if its work was never merged.', 'use `git branch -d`, which refuses to delete unmerged work.');
    }
  },
  ({ words }) => {
    const [sub, action] = gitArgs(words) ?? [];
    if (sub === 'stash' && (action === 'drop' || action === 'clear')) {
      return block('git-stash-drop', 'this permanently deletes stashed work.', 'leave the stash, or ask the human to drop it.');
    }
  },
  ({ words }) => {
    if (words[0] !== 'rm') return undefined;
    const args = words.slice(1);
    const recursive = hasFlag(args, 'r', '--recursive') || hasFlag(args, 'R');
    const force = hasFlag(args, 'f', '--force');
    if (recursive && force && !positional(args).every(isThrowaway)) {
      return block('rm-recursive', 'this deletes folders for good; there is no bin to restore them from.', 'delete only temporary or generated folders, or ask the human.');
    }
  },
  ({ words }) => {
    const compose = words[0] === 'docker-compose' ? words.slice(1) : words[0] === 'docker' && words[1] === 'compose' ? words.slice(2) : undefined;
    const dropsVolumes = compose !== undefined && compose[0] === 'down' && hasFlag(compose, 'v', '--volumes');
    const deletes = words[0] === 'docker' && ((words[1] === 'volume' && ['rm', 'prune'].includes(words[2] ?? '')) || (words[1] === 'system' && words[2] === 'prune'));
    if (dropsVolumes || deletes) {
      return block('docker-volumes', 'this deletes Docker volumes, which hold the databases\' data.', 'use `docker compose down` without `-v`, which keeps the data.');
    }
  },
  ({ words, text }) => {
    if (words[0] === 'psql' && /\b(drop|truncate)\b/i.test(text)) {
      return block('sql-destructive', 'DROP and TRUNCATE delete database data for good.', 'ask the human to run it.');
    }
  },
  ({ words }) => {
    if (words[0] === 'gh' && words[1] === 'pr' && words[2] === 'merge') {
      return block('gh-merge', 'only a human merges a pull request (AGENTS.md).', 'ask the human to review and merge it.');
    }
  },
  ({ words }) => {
    const changesPr = ['edit', 'comment', 'close', 'ready', 'reopen'].includes(words[2] ?? '');
    const isPr9 = words.slice(3).some((w) => w === PR_9 || w === `#${PR_9}` || /\/pull\/9$/.test(w));
    if (words[0] === 'gh' && words[1] === 'pr' && changesPr && isPr9) {
      return block('pr-9-frozen', 'PR 9 is the case-study demo and stays exactly as presented; editing it re-runs its checks.', 'only read it: `gh pr view 9`.');
    }
  },
];

/** Temporary and generated folders: deleting them loses nothing that can't be rebuilt. */
const GENERATED = ['node_modules', 'reports', 'test-results', '.stryker-tmp', 'coverage', 'playwright-report'];
function isThrowaway(path: string): boolean {
  if (/^(\/tmp\/|\/private\/tmp\/|\$TMPDIR\/|\$\{TMPDIR\}\/)./.test(path)) return true;
  return GENERATED.includes(path.replace(/^\.\//, '').replace(/\/$/, ''));
}

/** Splits a command line into its separate commands, so each one is judged. */
function parts(command: string): Part[] {
  return command
    .split(/&&|\|\||[;|\n]/)
    .map((text) => {
      const words = text
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => w.replace(/^['"(]+|['")]+$/g, ''));
      while (words[0] !== undefined && (/^[A-Za-z_]\w*=/.test(words[0]) || words[0] === 'sudo')) words.shift();
      return { words, text };
    })
    .filter((part) => part.words.length > 0);
}

/** Decides whether the agent may run `command`. `currentBranch` is the branch checked out where it runs. */
export function checkCommand(command: string, currentBranch: string): Verdict {
  // Piping a download into a shell runs code nobody read; it spans two parts, so it is checked on the whole line.
  if (/\b(curl|wget)\b[^|]*\|\s*(sudo\s+)?(ba|z)?sh\b/.test(command)) {
    return block('pipe-to-shell', 'this runs code from the internet that nobody has read.', 'download the file, read it, then ask the human to run it.');
  }
  for (const part of parts(command)) {
    for (const rule of RULES) {
      const verdict = rule(part, currentBranch);
      if (verdict !== undefined) return verdict;
    }
  }
  return ALLOW;
}

/**
 * The hook's answer to Claude Code for one tool call (the JSON it sends on stdin):
 * exit code 2 with a message blocks the command; exit code 0 and silence let it run.
 * Unreadable input is let through, so a broken call never breaks the session.
 */
export function hookAnswer(input: string, currentBranch: string): { exitCode: 0 | 2; stderr: string } {
  let command: unknown;
  try {
    command = JSON.parse(input)?.tool_input?.command;
  } catch {
    command = undefined;
  }
  if (typeof command !== 'string') return { exitCode: 0, stderr: '' };

  const verdict = checkCommand(command, currentBranch);
  if (verdict.decision !== 'block') return { exitCode: 0, stderr: '' };
  return { exitCode: 2, stderr: `BLOCKED (${verdict.rule}): ${verdict.reason} Instead: ${verdict.instead}\n` };
}

/** The current git branch where the hook runs, or '' outside a repo (then branch rules don't apply). */
function currentBranch(): string {
  try {
    return execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

/** Run by Claude Code: only the input and output; every decision is in hookAnswer. */
function runAsHook(): void {
  const answer = hookAnswer(readFileSync(0, 'utf8'), currentBranch());
  process.stderr.write(answer.stderr);
  process.exitCode = answer.exitCode;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) runAsHook();
