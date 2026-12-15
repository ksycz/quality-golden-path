# Claude Code hooks

Learning note for the agent command guard. What it is, why it is here, and what would change in the cloud.

## What a hook is

A coding agent doesn't type into a terminal. It asks Claude Code to run a **tool**, for shell commands the `Bash` tool. A **hook** is a program of ours that Claude Code runs automatically at a fixed moment around a tool. Claude Code runs it, not the agent, so the agent can't skip it.

This repo uses one moment, **`PreToolUse`**: before a tool runs.

1. The agent wants to run, say, `git reset --hard`.
2. Claude Code starts the hook and sends the tool call as JSON on standard input: `{"tool_input":{"command":"git reset --hard"}}`.
3. The hook answers with its exit code:
   - `0` and nothing on standard output: the command runs.
   - `0` and a JSON decision, `"permissionDecision": "ask"`: Claude Code stops and **asks the human**, showing the reason.
   - `2`: the command is **blocked**; what the hook wrote to stderr is shown to the agent, so it learns why and what to do instead.
   - Anything else means the hook itself failed. That is reported, but it does **not** block.

## Why this one is here

The agent can type a destructive command by mistake: `git reset --hard`, `git push --force`, `rm -rf src`, `docker compose down -v`. Asking it to "be careful" is a wish. The guard in [`.claude/hooks/command-guard.ts`](../../.claude/hooks/command-guard.ts) is a rule it can't skip. [`.claude/settings.json`](../../.claude/settings.json) switches it on for `Bash` and for the tools that change files (`Edit`, `Write`, `MultiEdit`, `NotebookEdit`). It also blocks shell commands that change `requirements/` (a redirect, `sed -i`, `tee`, `cp`, `mv`, `rm`, `git checkout`), because the settings' deny rule covers only the Edit and Write tools. It reads command text, so a script that writes the file still gets through; the code owner's review on `requirements/` is the backstop.

It lives **in the repo**, not in personal settings, because it is a team rule: reviewed in pull requests, tested, and the same for everyone who clones the repo.

It only guards the agent. Commands a person types in their own terminal are never blocked.

## Block or ask

Some actions are never right for an agent, so the guard **blocks** them. Others are sometimes right, but a person should say yes first. For those it **asks**:

| Rule | Asks before | Runs freely |
|---|---|---|
| `guild-file` | changing a QA Guild file: `quality.yml`, `risks.yml`, `AGENTS.md`, `CLAUDE.md`, `CODEOWNERS`, `.github/`, `.claude/` (so the guard guards itself) | reading one, `git diff AGENTS.md` |
| `publish` | a GitHub release, a pushed tag, `npm publish`, changing the repo or an issue, a `gh api` call that writes | `gh release view`, pushing a branch, `gh pr create` |
| `npm-new-package` | installing or running a package the project doesn't have: `npm install`, `npx`, `pnpm dlx` | `npm ci`, `npx vitest` |

A new package gets its own rule because installing it can run its code on the laptop before any check in CI sees it. An agent can also invent a package name that an attacker has registered ("slopsquatting").

If one command line has both, a block wins over an ask.

## How it is tested

A guard can be wrong in two ways:

- **Too loose:** a destructive command gets through.
- **Too strict:** a safe command is blocked. People then switch the guard off, and it protects nothing.

So [`tests/command-guard.test.ts`](../../tests/command-guard.test.ts) and [`tests/guard-ask-rules.test.ts`](../../tests/guard-ask-rules.test.ts) test both sides of every rule, the same way money rules get boundary tests: each blocked command (`git checkout -- file`) has a safe look-alike that must stay allowed (`git checkout -b branch`). They also run the hook the way Claude Code does, with JSON in and the exit code out, and feed it broken input to show it never breaks a session.

To try it by hand:

```bash
echo '{"tool_input":{"command":"git reset --hard"}}' | node .claude/hooks/command-guard.ts; echo "exit code: $?"   # blocked, 2
echo '{"tool_name":"Edit","tool_input":{"file_path":"quality.yml"}}' | node .claude/hooks/command-guard.ts; echo " exit code: $?"   # asks, 0
```

## What we tried and learned

- The first live check blocked a whole command line that created a folder **and** ran `git stash clear`: one dangerous part blocks the whole line, so not even the safe part ran.
- The guard blocks `git stash clear` even in an empty scratch repo. That is on purpose: it reads text and can't reliably tell a scratch repo from a real one, and "allow it if the folder looks temporary" is the kind of loophole that one day lets a real deletion through.
- The known false positive showed up for real: while the agent was writing new test rows, the guard blocked its shell command because the text contained a download piped into a shell. The agent wrote the file with its file editor instead, which runs nothing. The guard stayed as it is.
- A guard stops **honest mistakes**. A determined agent could hide a command inside a script. CI gates and pull request review stay the real safety net.
- In the owner's words: "I learnt how to set hooks and that they are good for guarding."

## In the cloud

The principle is the same, dangerous actions need a human, but the guard sits elsewhere:

- **Branch protection** on GitHub: nobody can push straight to `main` or force-push it. The rule lives on the server, not on one laptop.
- **Least-privilege permissions (IAM):** the deploy robot gets only the rights it needs, so it can't delete a database even if it tries.
- **Terraform `prevent_destroy`:** marks a resource, such as the production database, so `terraform destroy` refuses to delete it.
- **Protected environments:** a release to production waits for a named approver.

## Next

The next step blocks reading secrets and customer data, and writing card numbers or IBANs into a file. It adds the hook on the `Read` tool.
