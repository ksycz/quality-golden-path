# quality-golden-path

A small, public demo of a **quality golden path for teams where coding agents write much of the code**.

> Prove it before release. Confirm it in production.

The domain is synthetic: a payment service's **daily transfer limit**. Nothing here comes from any real company, and all data is made up.

**Dashboard:** https://ksycz.github.io/quality-golden-path/: the four headline metrics on synthetic data, one of them getting worse on purpose. Build it locally with `npm run dashboard`.

## Start here: the demo

[Pull request 9](https://github.com/ksycz/quality-golden-path/pull/9) is the demo. A coding agent added a rule, "a single transfer may be at most €2,000.00", wrote `<` where the rule needs `<=`, and wrote tests that check what its code does. It was never merged: it stayed open, labelled "do not merge", through the case-study presentation, and was closed on 12 December 2026. Its page and its red checks are still there, and its branch `feat/single-transfer-max` is kept. The release [`v1.0-case-study`](https://github.com/ksycz/quality-golden-path/releases/tag/v1.0-case-study) records the repo and the pull request's checks as they were shown. Since then, `main` has its own maximum for one transfer, €10,000.00 (REQ-TL-7 in `requirements/transfer-maximum.md`). The demo's €2,000.00 rule, REQ-TL-6, exists only in pull request 9.

1. **The checks:** every test passes and every new line runs, yet `gate · can this PR merge?` is required and red.
2. **The run's Summary page:** mutation testing on the changed code scores 75% against a bar of 80%, and lists the surviving mutants. The one on line 13 (`<` changed to `<=`) is the real bug: a transfer of exactly €2,000.00 is rejected.
3. **Try the fix yourself.** You work in a separate folder, so the demo branch stays as it is for the next reader. You need Git, Node 26 (see `.nvmrc`; `engines` in `package.json` lists the older versions that also work) and a coding agent, such as Claude Code.

   Put the PR's code in its own folder and see the gate fail:

   ```bash
   git clone https://github.com/ksycz/quality-golden-path.git
   cd quality-golden-path
   git worktree add ../demo-fix origin/feat/single-transfer-max
   cd ../demo-fix && npm ci
   npm run gates        # red: mutation 75.00%, 9 killed, 3 survived
   ```

   Start your coding agent in `demo-fix` (for Claude Code, run `claude`) and give it one sentence: *"Fix the failing gate, follow AGENTS.md."* The Guide sends it to the requirement, so it should add tests for €2,000.00 (allowed) and €2,000.01 (rejected), see the first one fail, and change `<` to `<=` on line 13.

   Check its work with `npm run gates`: you want "13 of 13 gates passed", with mutation at 80% or above. Keep the fix local: don't push it, so the demo branch stays as it is for the next reader. When you're done, remove the copy: `cd ../quality-golden-path && git worktree remove --force ../demo-fix`.

## How this maps to the strategy

| Idea | In this repo |
|---|---|
| **Guide**: what agents read | `AGENTS.md`, `CLAUDE.md` and `.claude/skills/writing-tests/` |
| **Gate**: what CI enforces | `.github/workflows/quality.yml`, with thresholds from `quality.yml` and one required check, `gate` |
| **Golden Path**: where a team starts | The repo as a whole: clone it, and the Guide and the Gates already work |
| **Risk Tier 1**: money, identity, access | Declared in `quality.yml`; the risks are listed in `risks.yml` |
| **Risk Coverage**: are the listed risks protected by tests that catch mutants? | `npm run risk-coverage` |

## What's here

| Path | What it is |
|---|---|
| `requirements/daily-transfer-limit.md` | The requirement: the source of truth for every test |
| `requirements/transfer-maximum.md` | The maximum for one transfer, €10,000.00. REQ-TL-6 is left out on purpose: it is the demo's rule in pull request 9 |
| `requirements/idempotent-transfers.md` | A repeated transfer is sent once: the `Idempotency-Key` header on `POST /transfers` (REQ-TL-9) |
| `requirements/customer-id.md` | What a customer id may be: 1 to 40 lowercase letters, digits or dashes (REQ-TL-10) |
| `risks.yml` | The risk list, each risk with a likelihood: high if seen in this repo, medium with no evidence yet or seen elsewhere, low if prevented by design and never seen. Impact comes from the tier in `quality.yml`. Tests name the risk they prove |
| `src/transfer-limit.ts` | `decideTransfer()`: approve or reject a transfer |
| `tests/` | Example tests from the requirement, plus property-based tests |
| `AGENTS.md` | **The Guide**: the rules every coding agent (and person) follows here |
| `CLAUDE.md` | Imports `AGENTS.md`, plus Claude Code specifics. One Guide, many agents |
| `.claude/skills/writing-tests/` | A skill: how to write a test from the requirement, with a bad and a good example |
| `evals/writing-tests/` | Three evaluations for that skill, how to run them with and without it, and the latest results |
| `.claude/hooks/command-guard.ts` | The agent command guard, switched on in `.claude/settings.json`: blocks destructive shell commands and shell writes to `requirements/` before a coding agent runs them, and asks a person before the agent changes a QA Guild file, publishes or installs a new package. Tested in `tests/command-guard.test.ts` and `tests/guard-ask-rules.test.ts` |
| `docs/learning/` | Learning notes: Claude Code hooks, and mutation testing on the guard |
| `.github/pull_request_template.md` | Requirement, risks touched and test intent on every code change; "How to test locally" and "Not tested, and why" on every PR |
| `smoke/`, `e2e/` | Playwright: API smoke tests against the running service, and a customer's day on the transfer page in Chromium |
| `dashboard/` | Builds the dashboard page from synthetic data in `dashboard/data.json` |
| `ROADMAP.md` | What is done, what comes next and what is left out on purpose |

## Commands

Run once after cloning:

```bash
nvm use     # switch to Node 26 (version in .nvmrc)
npm ci      # install exactly the versions in package-lock.json
```

| Command | What it does | Time |
|---|---|---|
| `npm test` | Runs the example and property-based tests once | ~1 s |
| `npm run test:watch` | Re-runs the tests every time you save a file | |
| `npm run coverage` | Runs the Vitest tests once and reports which lines and branches of the code Stryker mutates no test ran: a table in the terminal and `coverage/index.html`. A report for reviewers, not a gate: coverage shows what ran, not what was checked, so mutation score stays the gate | ~20 s |
| `npm start` | Starts the transfer page on http://127.0.0.1:4310/ (add `?customer=ana` to be another customer) and its API: `GET /health`, `POST /transfers/decision`, `POST /transfers` (an optional `Idempotency-Key` header sends a repeat once, REQ-TL-9), `GET /transfers/today` | |
| `npm run smoke` | Smoke tests: Playwright starts the real server and calls it. No browser needed | ~1 s |
| `npm run e2e` | End-to-end tests: Playwright drives the transfer page in Chromium through a customer's day. Shows SKIP if Chromium isn't installed (`npx playwright install chromium`); CI always runs them | ~5 s |
| `npm run typecheck` | Checks TypeScript types without building anything | ~1 s |
| `npm run lint` | ESLint: likely bugs and unused code | ~1 s |
| `npm run check:risks` | Fails if a risk in `risks.yml` has no `describe` naming the risk and its requirement ID, or no likelihood of low, medium or high | <1 s |
| `npm run check:names` | Fails if a word from the hashed deny list appears in any file | <1 s |
| `npm run check:data` | Fails on real-looking card numbers (Luhn) or IBANs (check digits and country length), in any file, docs included. Payment providers' documented test values, listed in `scripts/payment-data.mjs`, pass | <1 s |
| `npm run check:secrets` | Runs gitleaks for tokens, keys and passwords before you push. Shows SKIP if gitleaks isn't installed (`brew install gitleaks`); CI always scans | <1 s |
| `npm run check:size` | Counts changed lines against `origin/main`: warns above 400, fails above 1,000 unless the PR says why. Moves, lockfiles and reports don't count | <1 s |
| `npm run check:tests` | Compares the tests the runners load with `origin/main`, by name, plus `expect()` assertions and skips: a test gone (a rename counts as removed plus added), fewer assertions or more skips fail in CI. A code owner's review approves the change; a `Test removed: …, approved by <login>` line in the PR description records why, and in CI the login must be a code owner, a user listed in the base branch's `.github/CODEOWNERS`, with an approving review on the PR (locally neither is checked; `@org/team` entries never match, as the job's token can't read team members). A sole code owner can't approve their own waiver: GitHub doesn't let an author approve their own PR. In this demo that is on purpose; the only way past it is for the owner to change the ruleset itself, because the live ruleset has no bypass list. A loosened assertion keeps every count: mutation testing and the review catch it | <1 s |
| `npm run check:suppressions` | Fails in CI when the branch adds a comment that switches a check off: `eslint-disable`, `biome-ignore`, `@ts-ignore`, `@ts-expect-error` or `// Stryker disable`, counted in the comments of changed code files against `origin/main`. The same words in strings or docs don't count. A code owner's review approves one; a `Suppression added: <what>: <why>, approved by <name>` line in the PR description records why, and a line without a reason counts for nothing; in CI `<name>` must be a code owner with an approving review on the PR, as for removed tests | <1 s |
| `npm run check:deps` | Every package added to `package.json` must exist on npm and be named in the PR with a reason. In CI it runs before anything is installed, from the base branch's copy of the script | ~1 s |
| `npm run check:title -- "feat: x"` | Checks a PR title against Conventional Commits | <1 s |
| `npm run check:description -- body.md` | Checks a PR description against the PR template: every section filled in, "How to test locally" with this change's own steps, and on a code change the Tier 1 requirement, risks touched and test intent; on every PR what was not tested, and why | <1 s |
| `npm run mutation` | Mutation testing on all code; report in `reports/mutation/index.html`. CI runs it each night (`nightly-full.yml`) | ~1 min here |
| `npm run mutation:changed` | Mutation testing only on the files `stryker.config.mjs` mutates (`src/`, `.claude/hooks/`, `scripts/payment-data.mjs`) that changed vs `origin/main`, including uncommitted and new files. This is what `gates` and CI run | varies |
| `npm run risk-coverage` | Tier 1 Risk Coverage from a full mutation run: per risk in `risks.yml`, the mutants in the code its tests run and how many the suite catches. A risk counts at 80% or more. Not a gate; the dashboard's numbers stay synthetic | ~1 min |
| `npm run gates` | Everything above, in CI's stages: Stage 0 PR checks (names, payment data, secrets, size, tests kept, no checks switched off) and the new-packages check, then Stage 1 and the rest; a failed new-packages check skips them, as in CI. One PASS/FAIL/SKIP report; on failure it shows only what broke | ~10 s here |

```bash
npm run gates                       # run every gate locally before opening a PR
open reports/mutation/index.html    # see which mutants the tests killed or missed (macOS)
```

**The API has no authentication, on purpose.** It is a demo: `POST /transfers` and `GET /transfers/today` take the customer from the request, so anyone can read any customer's remaining limit or send as them. In a real service that is broken object level authorisation, [OWASP API1:2023](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/). A real service takes the customer from the authenticated session, never from the request, and has tests that one customer can't read or spend another customer's limit.

## Quality gates in CI

`.github/workflows/quality.yml` runs on every pull request. It first decides from the **changed files** (never the PR title) whether the change is docs-only; docs-only changes run only Stage 0, the PR checks. One final job, `gate`, is the single required check on `main`. The ruleset also requires a PR to be up to date with `main` before it merges, so `gate` has passed on the code that lands.

| Job | What it checks |
|---|---|
| Which gates apply | Code or docs-only, from the changed files |
| Stage 0 · PR checks | PR title and description, names, no real payment data, size, tests kept, no checks switched off, secrets. The tests-kept and no-checks-switched-off guards run the base branch's copy of their script, so a PR can't change them to pass itself. Runs on every PR, docs included. It installs nothing and needs no other job, so it runs beside Stage 1, not before it |
| Stage 0 · New packages | Every package the PR adds exists on npm and is named with a reason. Runs on every PR and installs nothing. Every job that runs `npm ci` waits for it, so a package it rejects is never installed and its code never runs. It runs the base branch's copy of the script, so a PR that changes the check is judged by the old one; the PR's own changes to it are tested in Stage 1 |
| Stage 1 · Fast | Lint, types, example and property-based tests, every risk has a `describe` naming it and its requirement |
| Stage 2 · Smoke | The real service starts and answers |
| Stage 3 · End to end | A customer's day on the transfer page |
| Evidence | Mutation testing on changed code; Tier 1 needs 80%. Starts after Stage 1, at the same time as Stages 2 and 3 |
| `gate · can this PR merge?` | Passes only when every stage that applies has passed |

Stage 2 (smoke) and Evidence (mutation testing) run in parallel after Stage 1; Stage 3 starts once smoke passes, so a service that doesn't start never reaches the slow browser stage. Evidence has no stage number because it runs at the same time as Stages 2 and 3 and neither waits for it. A full run takes about a minute.

A new push to a PR cancels that PR's older run. Every run on `main` finishes: each has its own concurrency group, so a later merge never cancels or replaces it.

### Nightly full run

On a PR and on `main`, Evidence mutates only the changed files. `.github/workflows/nightly-full.yml` runs every night, and by hand, over everything: all the tests, then `npm run mutation` on all the code `stryker.config.mjs` mutates. It fails under the bar in `quality.yml`, and its Summary page has the score and every surviving mutant. It is not a PR check, and `gate` never waits for it. Rerun it locally with `npm test && npm run mutation`.

Both Evidence and the nightly run also keep the score and the surviving mutants as a run artifact, `mutation-evidence-<run id>-<attempt>`, pass or fail. It is kept 90 days, GitHub's default and the most a public repo can set; a private repo can set up to 400 ([GitHub docs: retention period for artifacts and logs](https://docs.github.com/en/organizations/managing-organization-settings/configuring-the-retention-period-for-github-actions-artifacts-and-logs-in-your-organization)). Evidence needed for longer, such as for an audit, must be exported elsewhere before then.

### Property-based tests: fixed seed on PRs, random seed each night

The property tests (fast-check) state a rule for any amounts and try random inputs. On a PR, and in `npm run gates` and mutation testing, they use a **fixed seed** and **100 runs** per property, set once in `tests/fast-check.setup.ts`: the same commit always tries the same inputs, so a PR goes red because of its change, never because of a lucky draw. 100 is fast-check's default; the properties build their boundaries on purpose, so 100 runs meet them, and mutation testing reruns them per mutant, so more would slow it for little gain.

`.github/workflows/nightly-properties.yml` runs them every night, and by hand, with a **random seed** and 20,000 runs per property, to find inputs the fixed seed never tries. It is not a PR check. The seed is in the log and the job summary; on a failure the summary also has fast-check's `seed`, `path` and counterexample. Rerun it locally with `FC_SEED=<seed> FC_NUM_RUNS=<runs> npx vitest run property`.

**A failing input found this way becomes a permanent example in the test**, so the PR gate tries it on every run from then on: add it to the property's `fc.assert` options as `examples: [[...counterexample]]`, or write it as an example test next to the others. Fix the code, or ask the owner of the requirement if the requirement is silent on it; never drop the example.

| Path | What it is |
|---|---|
| `quality.yml` | The mutation bar and PR size limits the gates read, plus the Risk Tier, risk check switch and waivers, which no gate reads yet; owned by the QA Guild |
| `scripts/` | The gate scripts, each with a header saying what it checks |
| `stryker.config.mjs` | Mutation testing settings; the 80% bar comes from `quality.yml` |
| `.github/CODEOWNERS` | Who must approve changes to the quality configuration, and to tests and the configs that decide which tests run |
| `.github/rulesets/main.json` | A reviewable copy of the team ruleset for `main`: one approval, `gate` required, and the PR up to date with `main` |
| `.github/name-guard.sha256` | Hashes of words that must never appear in this repo |

**One code owner.** Every path in `.github/CODEOWNERS` names the repo's owner and nobody else. This is a one-person demo: GitHub doesn't let an author approve their own pull request, so nobody else approves the owner's PRs, and the live ruleset asks for no approvals. So a `Test removed:` or `Suppression added:` waiver on the owner's own PR fails in CI, on purpose; the only way past it is for the owner to change the ruleset itself, because the live ruleset has no bypass list. A real team names a second approver, for example a QA Guild team, so the person who wrote or ran a change is never the one who approves it (separation of duties).

## Built here, and only described

**Built and running:** the Guide, every gate above, branch protection on `main`, the agent command guard, the demo PR (closed, its branch kept), the transfer page and its API, the dashboard and Risk Coverage from a real mutation run.

**Described in the strategy, not built here:** the same Playwright journeys running against production on a schedule, with results and alerts in the team's existing monitoring; switching gates on by Risk Tier (this repo has one Tier 1 service, so every gate runs); nightly Risk Coverage (here `npm run risk-coverage` runs by hand; the nightly runs are the property search and the full mutation run above); the AI Advisor; canary releases; contract tests; tiering per change. The dashboard's numbers are synthetic.

[`ROADMAP.md`](ROADMAP.md) lists what is done, what comes next and what is left out on purpose.
