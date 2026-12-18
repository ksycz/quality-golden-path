// Agent command guard: a Claude Code PreToolUse hook that blocks destructive shell commands,
// and shell commands that change `requirements/`, before a coding agent runs them. It also stops and
// asks the human before the agent changes a QA Guild file, publishes something or installs a new package.
// Wired in .claude/settings.json; tested in tests/command-guard.test.ts and tests/guard-ask-rules.test.ts.
//
// Why it lives in the repo: it is a team rule, so it is reviewed in pull requests, tested,
// and the same for everyone who clones the repo. Personal settings are none of those.
//
// How it answers Claude Code: exit code 0 lets the command run; exit code 2 blocks it, and
// what we write to stderr is shown to the agent, so it learns why and what to do instead.
// The third answer, ask, is exit code 0 with a JSON decision on stdout: Claude Code then asks the human.
// A block in any part of a command wins over an ask in another.
//
// Every part of a compound command is checked (`cd src && git reset --hard`), because the
// dangerous part can be anywhere. The guard reads text and doesn't understand quotes, so it can
// block a little too much: a commit message is cut at `;`, `&&`, `||`, `|` and new lines like any
// other command, and a piece that then starts with a blocked command is blocked too
// (`git commit -m "stash first; git reset --hard after"`). A message that only mentions
// `git reset --hard` is allowed. The extra block is accepted, since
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
// The ask rules read text too, with the same gaps. Also not seen: a tag whose name doesn't look like a
// version (`git push origin nightly`), and a Guild file in a checkout outside the project folder, when
// it is named by its full path. CODEOWNERS and `npm run check:deps` are the backstops.
//
// To add a rule: write its blocked command and its safe look-alike as test rows first,
// watch them fail, then add a function to RULES below.

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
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

/** What the project has installed: package names from package.json, and the commands they bring. */
export interface Project {
  dependencies: string[];
  commands: string[];
}

interface Context {
  currentBranch: string;
  project: Project;
  /** The project's folder; paths are judged relative to it. */
  root: string;
}

type Rule = (part: Part, context: Context) => Verdict | undefined;

const NOTHING_INSTALLED: Project = { dependencies: [], commands: [] };
const ALLOW: Verdict = { decision: 'allow' };
const PR_9_BRANCH = 'feat/single-transfer-max';
const PR_9 = '9';

const block = (rule: string, reason: string, instead: string): Verdict => ({ decision: 'block', rule, reason, instead });
const ask = (rule: string, reason: string, instead: string): Verdict => ({ decision: 'ask', rule, reason, instead });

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
const isRequirement = (path: string) => /(^|\/)requirements(\/|$)/.test(path);

/** The QA Guild's files (AGENTS.md lists them), relative to the project's folder and in lower case. */
const GUILD_FILES = /^(quality\.yml|risks\.yml|agents\.md|claude\.md|codeowners|\.github(\/.*)?|\.claude(\/.*)?)$/;

/** Whether `path` is a QA Guild file of the project in `root`, or of one of its worktrees under `.claude/worktrees/`. */
function isGuildFile(path: string, root: string): boolean {
  const inProject = relative(root, resolve(root, path.replace(/^~(?=\/)/, homedir()))).toLowerCase(); // a Mac ignores case
  return GUILD_FILES.test(inProject.replace(/^\.claude\/worktrees\/[^/]+\//, ''));
}

/** Commands whose every path argument they change or remove (`mv` too; it also writes onto its target). */
const CHANGES_EVERY_PATH = ['rm', 'unlink', 'truncate', 'tee'];

/** The paths one command writes to, moves, copies onto, deletes or restores. */
function changedPaths({ words, text }: Part): string[] {
  // A redirect target, attached or not: `> a.md`, `>>a.md`, `2>a.md`, `> "a.md"`.
  const redirected = [...text.matchAll(/>>?\s*(\S+)/g)].map(([, target = '']) => unquoted(target));
  const [command = '', ...args] = words;
  const paths = positional(args);
  const target = paths.at(-1) ?? '';
  const ontoTarget = paths.slice(0, -1).map((source) => join(target, basename(source))); // `cp /tmp/a.md .` writes ./a.md
  if (command === 'mv') return [...redirected, ...paths, ...ontoTarget];
  if (CHANGES_EVERY_PATH.includes(command)) return [...redirected, ...paths];
  if (command === 'cp') return [...redirected, target, ...ontoTarget];
  const inPlace = hasFlag(args, 'i') || args.some((a) => /^(-i|--in-place)/.test(a)); // -i, -Ei, -pi, -i.bak, --in-place=.bak
  if ((command === 'sed' || command === 'perl') && inPlace) return [...redirected, ...paths];
  const [sub = '', ...gitRest] = gitArgs(words) ?? [];
  return ['checkout', 'restore', 'rm', 'mv'].includes(sub) ? [...redirected, ...gitRest] : redirected;
}

const askGuildFile = () =>
  ask(
    'guild-file',
    'this changes a QA Guild file: the quality configuration, the Guide or the agent\'s own guardrails (AGENTS.md).',
    'change it only when the task is about it, and say so in the pull request.',
  );

/** What each `gh` command does without changing anything on GitHub; any other action publishes. */
const GH_READS: Record<string, string[]> = {
  release: ['view', 'list', 'download', 'verify'],
  repo: ['view', 'list', 'clone', 'set-default'],
  issue: ['view', 'list', 'status'],
};

/** Whether `gh api` sends a change: a method other than GET, or fields without a method, which make it a POST. */
function ghApiWrites(args: string[]): boolean {
  const flag = args.findIndex((a) => /^(-X|--method)/.test(a));
  if (flag === -1) return args.some((a) => /^(-f|-F|--field|--raw-field|--input)/.test(a));
  const attached = args[flag]!.replace(/^(-X|--method)=?/, '');
  return (attached || args[flag + 1] || '').toUpperCase() !== 'GET';
}

/** A tag named in `git push`: `refs/tags/…`, or a name that looks like a version (`v1.0`, `1.0.0`). */
const isTag = (target: string) => /^(refs\/tags\/|v\d|\d+\.\d)/.test(target.split(':').pop() ?? '');

function publishes(words: string[]): boolean {
  const [command = '', group = '', action = ''] = words;
  if (command === 'gh') {
    if (group === 'api') return ghApiWrites(words.slice(2));
    return GH_READS[group] !== undefined && /^\w/.test(action) && !GH_READS[group].includes(action);
  }
  if (['npm', 'pnpm', 'yarn'].includes(command)) return ['publish', 'unpublish'].includes(group);
  const [sub, ...args] = gitArgs(words) ?? [];
  if (sub !== 'push') return false;
  const targets = positional(args).slice(1); // the first one is the remote
  return ['--tags', '--follow-tags', '--mirror'].some((flag) => args.includes(flag)) || targets[0] === 'tag' || targets.some(isTag);
}

/** `vitest@5.1.2` → `vitest`. A version that points elsewhere (`vitest@npm:other`) keeps its text, so it matches no known name. */
const packageName = (spec: string) => spec.replace(/(?<=.)@[^:/]*$/, '');

/** The packages `npx` would download: those named with -p, otherwise the command itself. Flags after the command belong to it. */
function npxPackages(args: string[]): string[] {
  const named: string[] = [];
  let i = 0;
  for (; args[i]?.startsWith('-'); i += 1) {
    if (args[i] === '-p' || args[i] === '--package') named.push(args[(i += 1)] ?? '');
    else if (args[i]!.startsWith('--package=')) named.push(args[i]!.slice('--package='.length));
  }
  return named.length > 0 ? named : args.slice(i, i + 1);
}

/** The packages one command would install or download, as written. */
function requestedPackages({ text }: Part): string[] {
  const [command = '', ...args] = wordsOf(text.replace(/\d?>>?\s*\S+/g, ' ')); // a redirect's target is not a package
  if (command === 'npx') return npxPackages(args);
  if (!['npm', 'pnpm', 'yarn'].includes(command)) return [];
  const [sub = '', ...packages] = positional(args);
  if (['install', 'i', 'add'].includes(sub)) return packages;
  if (['create', 'init'].includes(sub)) return packages.slice(0, 1).map((name) => `create-${name}`);
  const runsPackage = sub === 'dlx' || (command === 'npm' && (sub === 'exec' || sub === 'x'));
  return runsPackage ? npxPackages(args.slice(args.indexOf(sub) + 1)) : [];
}

const RULES: Rule[] = [
  // First, so a requirement gets its own message even when another rule would block the command too.
  (part) => {
    if (changedPaths(part).some(isRequirement)) {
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
  ({ words }, { currentBranch }) => {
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
  (part, { root }) => {
    if (changedPaths(part).some((path) => isGuildFile(path, root))) return askGuildFile();
  },
  ({ words }) => {
    if (publishes(words)) {
      return ask('publish', 'this makes something public or changes the repository on GitHub.', 'show the human exactly what will be published, and let them decide.');
    }
  },
  (part, { project }) => {
    const known = [...project.dependencies, ...project.commands];
    if (requestedPackages(part).some((spec) => !known.includes(packageName(spec)))) {
      return ask('npm-new-package', 'this downloads a package the project doesn\'t have, and can run its code on this laptop before any check has seen it.', 'use a dependency already in package.json, or check the package on npm and say why it is needed.');
    }
  },
];

/** Temporary and generated folders: deleting them loses nothing that can't be rebuilt. */
const GENERATED = ['node_modules', 'reports', 'test-results', '.stryker-tmp', 'coverage', 'playwright-report'];
function isThrowaway(path: string): boolean {
  if (/^(\/tmp\/|\/private\/tmp\/|\$TMPDIR\/|\$\{TMPDIR\}\/)./.test(path)) return true;
  return GENERATED.includes(path.replace(/^\.\//, '').replace(/\/$/, ''));
}

const unquoted = (word: string) => word.replace(/^['"(]+|['")]+$/g, '');

/** One command's words, quotes removed, with leading `NAME=value` settings and `sudo` dropped. */
function wordsOf(text: string): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean).map(unquoted);
  while (words[0] !== undefined && (/^[A-Za-z_]\w*=/.test(words[0]) || words[0] === 'sudo')) words.shift();
  return words;
}

/** Splits a command line into its separate commands, so each one is judged. */
function parts(command: string): Part[] {
  return command
    .split(/&&|\|\||[;|\n]/)
    .map((text) => ({ words: wordsOf(text), text }))
    .filter((part) => part.words.length > 0);
}

/**
 * Decides whether the agent may run `command`. `currentBranch` is the branch checked out where it runs.
 * Without a `project`, every package counts as new, so the guard asks.
 */
export function checkCommand(command: string, currentBranch: string, project = NOTHING_INSTALLED, root = ''): Verdict {
  // Piping a download into a shell runs code nobody read; it spans two parts, so it is checked on the whole line.
  if (/\b(curl|wget)\b[^|]*\|\s*(sudo\s+)?(ba|z)?sh\b/.test(command)) {
    return block('pipe-to-shell', 'this runs code from the internet that nobody has read.', 'download the file, read it, then ask the human to run it.');
  }
  const context = { currentBranch, project, root };
  const verdicts = parts(command).flatMap((part) => RULES.map((rule) => rule(part, context)).filter((v) => v !== undefined));
  return verdicts.find((v) => v.decision === 'block') ?? verdicts[0] ?? ALLOW; // a block wins over an ask
}

/** Claude Code's own tools that change a file, without passing through the shell. */
const EDIT_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];

/** Decides whether the agent may use a file `tool` on `path`. `root` is the project's folder. */
export function checkFileAccess(tool: string, path: string, root: string): Verdict {
  return EDIT_TOOLS.includes(tool) && isGuildFile(path, root) ? askGuildFile() : ALLOW;
}

interface HookAnswer {
  exitCode: 0 | 2;
  stderr: string;
  stdout?: string;
}

/** The verdict on one tool call; a call that names neither a command nor a file is let through. */
function judge(input: string, currentBranch: string, project: Project | undefined, root: string | undefined): Verdict {
  let call;
  try {
    call = JSON.parse(input);
  } catch {
    return ALLOW;
  }
  const command: unknown = call?.tool_input?.command;
  if (typeof command === 'string') return checkCommand(command, currentBranch, project, root);
  const path: unknown = call?.tool_input?.file_path ?? call?.tool_input?.notebook_path;
  return typeof path === 'string' ? checkFileAccess(call.tool_name, path, root ?? '') : ALLOW;
}

/**
 * The hook's answer to Claude Code for one tool call (the JSON it sends on stdin):
 * exit code 2 with a message blocks it; exit code 0 with a JSON decision on stdout asks the human;
 * exit code 0 and silence let it run. Unreadable input is let through, so a broken call never breaks the session.
 */
export function hookAnswer(input: string, currentBranch: string, { project, root }: { project?: Project; root?: string } = {}): HookAnswer {
  const verdict = judge(input, currentBranch, project, root);
  if (verdict.decision === 'allow') return { exitCode: 0, stderr: '' };
  const why = `${verdict.reason} Instead: ${verdict.instead}`;
  if (verdict.decision === 'block') return { exitCode: 2, stderr: `BLOCKED (${verdict.rule}): ${why}\n` };
  const hookSpecificOutput = { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: `${verdict.rule}: ${why}` };
  return { exitCode: 0, stderr: '', stdout: JSON.stringify({ hookSpecificOutput }) };
}

/** The current git branch where the hook runs, or '' outside a repo (then branch rules don't apply). */
function currentBranch(): string {
  try {
    return execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

/** What the project in `root` has installed. Whatever can't be read counts as not installed, so the guard asks. */
function installedIn(root: string): Project {
  const orNothing = (read: () => string[]) => {
    try {
      return read();
    } catch {
      return [];
    }
  };
  return {
    dependencies: orNothing(() => {
      const { dependencies, devDependencies } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
      return Object.keys({ ...dependencies, ...devDependencies });
    }),
    commands: orNothing(() => readdirSync(join(root, 'node_modules/.bin'))),
  };
}

/** Run by Claude Code: only the input and output; every decision is in hookAnswer. */
function runAsHook(): void {
  const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
  const answer = hookAnswer(readFileSync(0, 'utf8'), currentBranch(), { project: installedIn(root), root });
  process.stdout.write(answer.stdout ?? '');
  process.stderr.write(answer.stderr);
  process.exitCode = answer.exitCode;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) runAsHook();
