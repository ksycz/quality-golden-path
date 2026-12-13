// A throwaway git repo for testing the gate scripts the way CI runs them: a main branch with
// some files, then uncommitted changes on top, which the scripts compare with main.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPTS = fileURLToPath(new URL('../scripts', import.meta.url));

export interface ScratchRepo {
  /** Writes (or overwrites) files, as a change on top of main. */
  change(files: Record<string, string>): void;
  /** Deletes a file, as a change on top of main. */
  remove(path: string): void;
  /** Runs scripts/<script> in the repo, with the PR description in PR_BODY when one is given, plus any `extraEnv`. */
  run(script: string, prBody?: string, extraEnv?: NodeJS.ProcessEnv): { code: number | null; output: string };
  /** Runs any Node file in the repo, with `input` on standard input, the way a Claude Code hook is run. */
  runFile(file: string, input: string): { code: number | null; stdout: string; stderr: string };
  /** Deletes the repo. */
  cleanUp(): void;
}

export interface ScratchOptions {
  /**
   * Runs a copy of scripts/ from a separate folder, as CI runs the base branch's copy from
   * $RUNNER_TEMP/trusted, with this text as that copy's .github/CODEOWNERS; null leaves the file out.
   * Left out, the scripts run where they are and read this repo's own .github/CODEOWNERS.
   */
  codeowners?: string | null;
}

/** A repo whose main branch holds `files`. */
export function scratchRepo(files: Record<string, string>, options: ScratchOptions = {}): ScratchRepo {
  const dir = mkdtempSync(join(tmpdir(), 'qgp-scratch-'));
  const { codeowners } = options;
  const trusted = codeowners === undefined ? undefined : mkdtempSync(join(tmpdir(), 'qgp-trusted-'));
  if (trusted) {
    cpSync(SCRIPTS, join(trusted, 'scripts'), { recursive: true });
    if (typeof codeowners === 'string') {
      mkdirSync(join(trusted, '.github'));
      writeFileSync(join(trusted, '.github', 'CODEOWNERS'), codeowners);
    }
  }
  const scripts = trusted ? join(trusted, 'scripts') : SCRIPTS;
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  const write = (entries: Record<string, string>) => {
    for (const [path, text] of Object.entries(entries)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
  };

  git('init', '-q', '-b', 'main');
  write(files);
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'main');

  return {
    change: write,
    remove: (path) => rmSync(join(dir, path)),
    run: (script, prBody, extraEnv = {}) => {
      // Only what the scripts need from this machine, so CI's own variables can't leak in.
      const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: process.env.HOME, BASE_REF: 'main', NO_COLOR: '1', ...extraEnv };
      if (prBody !== undefined) env.PR_BODY = prBody;
      const result = spawnSync('node', [join(scripts, script)], { cwd: dir, env, encoding: 'utf8' });
      return { code: result.status, output: result.stdout + result.stderr };
    },
    runFile: (file, input) => {
      const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: process.env.HOME, NO_COLOR: '1' };
      const result = spawnSync('node', [file], { cwd: dir, env, input, encoding: 'utf8' });
      return { code: result.status, stdout: result.stdout, stderr: result.stderr };
    },
    cleanUp: () => {
      rmSync(dir, { recursive: true, force: true });
      if (trusted) rmSync(trusted, { recursive: true, force: true });
    },
  };
}
