# AGENTS.md: the Guide

This repo is a **Tier 1** service: it decides whether money moves. The quality bar is the Definition of Tested below. It applies the same way to people and to every coding agent.

## The oracle is the requirement

Requirements live in `requirements/`. Risks live in `risks.yml`, each linked to a requirement. Tests encode what the requirement says, never what the code happens to do: when code and requirement disagree, the requirement wins and the code is the bug.

- **Ask, don't guess.** When a requirement is unclear, silent on a case, or contradicts itself, stop and ask the human. Don't pick an answer and write it into a test: that turns a guess into a rule nobody agreed to.
- **Never change a requirement to fit the code.** A requirement changes only in a PR about that change, reviewed by its owner. `CODEOWNERS` asks for that review. `.claude/settings.json` blocks agents from editing `requirements/`, and the command guard (`.claude/hooks/command-guard.ts`) blocks shell commands that change it.

## Making a change

1. **Read** the requirement and the risks your change touches.
2. **Write the tests first**, from the requirement, and watch them go **red**. Before writing or reviewing any test, read `.claude/skills/writing-tests/SKILL.md`.
3. **Implement** until the tests go green.
4. **Run the local gates**: `npm run gates` runs everything CI runs, including mutation testing on the code you changed (committed or not). The README's Commands table explains each step.
5. **Open a pull request** using `.github/pull_request_template.md`. Under "How to test locally", give the exact steps that show this change working, and run them first. On a code change, also fill in the requirement, risks touched and test intent under "Tier 1 only". A check fails the PR without them.

Done means: every gate is green locally, and every risk your change touches has a test whose `describe` names its risk ID and requirement ID.

## Definition of Tested (Tier 1)

- Tests come from the requirement and name the risk and requirement they prove.
- Mutation score on changed code is at least 80%: tests must catch a real bug, not only pass.
- Money rules get boundary tests (exactly at the limit, one cent over, one cent under) and at least one property-based test (fast-check).
- Amounts are whole cents. Test amounts read in euros through `eur()` in `tests/money.ts`.
- Test data is synthetic. Secrets stay out of the repo, fixtures included.
- The change is also explored by hand, beyond what the tests script: the PR says under "How to test locally" what was tried and what it found.
- Non-functional checks are added where the risk calls for them: for example security for input from customers, accessibility for a page customers use, response time for an API under load.
- What was not tested, and why, is written in the PR under "Not tested, and why" ("Nothing" is an answer), so the risks left open are visible to the reviewer.

## Guardrails

- A failing test is information. Fix the code, or stop and ask the human. Removing or weakening a test needs a human. `npm run check:tests` fails a PR that removes a test by name (a renamed test counts as removed plus added), drops an assertion, or skips, focuses or expects a test to fail, in the files the runners load. The approval is a code owner's review on GitHub: `tests/`, `e2e/`, `smoke/`, the runner configs and `package.json` are in `.github/CODEOWNERS`. The line `Test removed: <what and why>, approved by <name>` in the PR description records why; on its own it approves nothing, and in CI `<name>` must be a code owner, a user listed by login in the base branch's `.github/CODEOWNERS`, with an approving review on the PR. A sole code owner can't approve their own waiver: GitHub doesn't let an author approve their own PR. In this demo that is on purpose; the only way past it is for the owner to change the ruleset itself, because the live ruleset has no bypass list.
- Switching a check off needs a human too. `npm run check:suppressions` fails a PR that adds an `eslint-disable`, `biome-ignore`, `@ts-ignore`, `@ts-expect-error` or `Stryker disable` comment. The approval is a code owner's review on GitHub. The line `Suppression added: <what>: <why>, approved by <name>` in the PR description records why, and counts only with a reason after what it names; on its own it approves nothing, and in CI `<name>` must be a code owner with an approving review on the PR, as for removed tests.
- In CI both guards run the base branch's copy of their script, so changing a guard doesn't change how your own PR is judged.
- Counting can't see a loosened assertion, such as `toBe` changed to `toBeDefined`. Mutation testing catches it when the PR also changes the code under test; on a PR that changes only tests, the code owner's review is what catches it.
- The quality configuration belongs to the QA Guild: `risks.yml`, `quality.yml`, `.github/`, `CODEOWNERS`, `.claude/` (the agent's settings, hooks and skills) and this file. Change it only when the task is about it, and say so in the PR.
- Prefer the dependencies already in `package.json`. Name every new one in the PR description, one line each: `New dependency: <name>: <why it is needed>`. `npm run check:deps` fails a new package without that line, and one that doesn't exist on npm. In CI it runs before anything is installed, using the base branch's copy of the script, so changing the script doesn't change how your own PR is judged.

## Pull requests

- Work on a branch; `main` accepts changes only through a PR.
- Titles follow Conventional Commits: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `ci:`, `chore:`, `build:`, `perf:`.
- Keep a PR under about 400 changed lines; `npm run check:size` counts them. Over 1,000 needs a line `Large PR: <why it can't be split>` in the description.
- Keep refactors and behaviour changes in separate PRs. A refactor leaves the tests unchanged; that is how it proves nothing changed.
- The person who ran the agent is the PR's author and does not approve it.
