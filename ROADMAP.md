# Roadmap

What this repo has, what comes next, and what is left out on purpose. Each item lands as one small pull request with a Conventional Commits title, so the history reads like this list.

The plan follows the strategy: first **prove it before release**, then **confirm it in production**.

## Done

In the order it landed.

| # | Change | What it added |
|---|---|---|
| 1 | feat: daily transfer limit | The requirement, the risk list, `decideTransfer()` and its example and property-based tests |
| 2 | feat: the Guide | `AGENTS.md`, `CLAUDE.md`, the writing-tests skill and the PR template |
| 3 | docs: licence name | Author name in the licence |
| 4 | ci: quality gates | Gates picked by changed files, one `gate` job, mutation testing on changed code, name guard, payment data and secrets scans, and one readable report from `npm run gates` |
| 5 | docs: payment service wording | Generic payment service wording in the README and the requirement |
| 6 | docs: roadmap | This file |
| 7 | Repo setting: required check | `gate` is a required check on `main`, accepted only from GitHub Actions, so a red gate blocks the merge |
| 8 | ci: PR size warning | Warns above 400 changed lines; above 1,000 the PR needs a `Large PR:` reason. Moves, lockfiles and reports don't count, and refactors get no automatic exception. The Guide keeps refactors and behaviour changes in separate PRs |
| 9 | Repo settings: security | Dependabot alerts on; workflows from outside contributors wait for approval; merged branches are deleted. Already on before: read-only workflow token, secret scanning with push protection |
| 10 | Demo PR (pull request 9) | An agent adds a €2,000 single-transfer maximum with `<` instead of `<=`, and tests that mirror the code. Every line runs and every test is green, but mutation scores 75% and `gate` blocks the merge. It stayed open, labelled "do not merge", through the case-study presentation and was closed without merging on 12 December 2026; its branch is kept, and the release `v1.0-case-study` records the state that was shown |
| 11 | ci: local gates like CI | `npm run gates` mutates only the code changed on the branch, including files not yet committed, so the laptop gives the same answer as CI |
| 12 | chore(deps): test tooling | Vitest 5.1.1, and patched `minimatch` and `qs` through overrides. Dependabot alerts went from 9 (3 critical) to 0 |
| 13 | test: smoke tests | A small HTTP API around the limit check (`npm start`), unit tests for its routing and input checks, and four Playwright API smoke tests against the running server. Stage 3 in CI, beside mutation |
| 14 | ci: clearer run page | Jobs named by what they check, a final check called `gate · can this PR merge?`, a Detail column on the Summary page, and the surviving mutants listed with the line of code they changed |
| 15 | ci: quiet Vitest summary | Vitest no longer adds its own report to the Summary page once per mutant |
| 16 | feat: transfer page | A page where a customer sends transfers and sees what is left of today's limit, on the same API |
| 17 | test: end-to-end tests | Playwright in Chromium on the transfer page, one test per Tier 1 risk. Stage 4 in CI, with a trace and report kept when a test fails |
| 18 | ci: PR description check | Cheap checks fail a PR whose description skips the template's sections, or whose "How to test locally" has only the default commands |
| 19 | feat: dashboard metrics | The four headline metrics and the good-or-lucky boxes, computed from 12 weeks of synthetic data, with tests |
| 20 | feat: dashboard page | One static page from `npm run dashboard`: 4-week trends with counts, "What isn't working", good or lucky, diagnostics |
| 21 | ci: dashboard on GitHub Pages | Published after the gate passes on main: https://ksycz.github.io/quality-golden-path/ |
| 22 | feat: dashboard metrics as JSON | `npm run dashboard` also writes `metrics.json`, the page's numbers for other tools, computed by the same functions |
| 23 | feat: Risk Coverage from a real run | `npm run risk-coverage` reads `risks.yml` and the mutation report: a risk counts when the suite catches 80% or more of the mutants in the code its tests run |
| 24 | docs: README starts with the demo | The README opens with pull request 9 and says what is built and what is only described |
| 25 | fix: quality config and docs | The mutation bar is read from `quality.yml`; synthetic teams are named "Team …"; docs match the strategy |
| 26 | ci: guard removed tests and new packages | Cheap checks fail a PR that removes or skips tests without a named approver, or adds a package that isn't on npm or isn't named with a reason. A boundary property test and a one-reason customer-id test |
| 27 | feat: agent command guard | A Claude Code hook in the repo (`.claude/hooks/command-guard.ts`) blocks destructive commands before the agent runs them: lost git work, force pushes, pushes to `main`, `rm -rf` outside temporary folders, deleting Docker volumes, `DROP`/`TRUNCATE`, merging PRs, changes to pull request 9, and piping downloads into a shell. Tested on both sides: each blocked command has a safe look-alike that must stay allowed |
| 28 | docs: learning notes on the guard | `docs/learning/`: how Claude Code hooks work, and what mutation testing found in the guard's first tests |
| 29 | ci: mutation-test the agent hooks | Mutation testing covers `.claude/hooks/` as well as `src/`, so a change to the guard needs tests that catch real mistakes |
| 30 | refactor: one card and IBAN detector | The payment-data scan and its tests share one `findPaymentData()` in `scripts/payment-data.mjs` |
| 31 | fix: gates check the Definition of Tested | A `describe` must name both the risk and its requirement; the PR description needs the Tier 1 section on a code change and "Not tested, and why" on every PR |
| 32 | ci: Stage 0 · PR checks | "Cheap checks" renamed to Stage 0 · PR checks, the name CI, the README and `npm run gates` now share |
| 33 | fix: the requirement is the oracle | The Guide says to ask when a requirement is unclear and never to change one to fit the code; `.claude/settings.json` denies agents Edit and Write on `requirements/`, and `CODEOWNERS` asks the owner to review it |
| 34 | feat: transfer maximum | One transfer is at most €10,000.00 (REQ-TL-7, in its own file), and a broken limit from our own system is a system error, not a rejection (REQ-TL-8). REQ-TL-6 stays the demo's |
| 35 | fix: payment scan checks IBANs properly | IBANs are checked with their MOD 97 check digits and country length, card numbers stuck to letters are found, and the scan runs on docs-only PRs too |
| 36 | fix: test guard gaps | The removed-tests check compares tests by name, ignores comments and strings, counts every skip form, and reads the runner configs. A code owner's review approves a removal |
| 37 | docs: one wording for approvals | The Guide, the PR template, the README and the scripts say the same thing about who approves a test removal |
| 38 | feat: guard protects requirements | The command guard also blocks shell commands that change `requirements/` (a redirect, `sed -i`, `tee`, `cp`, `mv`, `rm`, `git checkout`), which the settings' deny rule can't see |
| 39 | fix: IBANs next to letters | The payment scan finds IBANs stuck to letters, followed by a letter in the other case, and in groups split by dots or hyphens |
| 40 | ci: installs wait for the package check | The new-packages check moves to its own Stage 0 job, and every job that runs `npm ci` waits for it, so a made-up or unnamed package is never installed. The other PR checks still run beside the tests |
| 41 | fix: package check gaps | The dashboard publishes by hand only from main, so it never installs a branch that skipped the new-packages check. Under `npm run -s` the check still says a missing package does not exist on npm |
| 42 | ci: the package check runs the base branch's code | In CI the new-packages check runs the base branch's copy of the script on the PR's `package.json`, so a PR that changes `scripts/` can't make the check pass itself. It asks npm from its own folder, so a PR's `.npmrc` can't point it at another registry |
| 43 | feat: risks have a likelihood | Each risk in `risks.yml` has a likelihood of low, medium or high, and `npm run check:risks` fails one without it. The scale is defined in the file: high if seen in this repo, medium with no evidence yet, low if prevented by design. Impact comes from the tier in `quality.yml`, so `risks.yml` no longer repeats it. The flaky test quarantine idea says a code owner approves each quarantine |
| 44 | ci: smoke first with a time limit, and a check against suppression comments | Smoke has a time limit and Stage 4 waits for it, so a service that doesn't start skips the browser stage. Smoke keeps to a healthy service and one valid transfer; the limit rules stay in the unit and e2e tests. A Stage 0 check fails a PR that adds `eslint-disable`, `biome-ignore`, `@ts-ignore`, `@ts-expect-error` or `Stryker disable` comments without a `Suppression added:` line and a code owner's review. In CI both description-approved guards run the base branch's copy of their script, and the Guide and PR template document the new line |
| 45 | ci: stage numbers follow the real order | Smoke is Stage 2 and end to end is Stage 3. Mutation testing runs beside them, so it has no stage number: `Beside Stages 2–3 · Evidence`. Every job name's checks are a plain comma list, so a page that splits them at commas reads them right. The workflow, the README and `npm run gates` use the same names |
| 46 | feat: idempotent transfers | `POST /transfers` takes an optional `Idempotency-Key` header: a repeat with the same key, customer and amount in cents gets the first answer and uses the limit once, and the same key with a different body gets 422 (REQ-TL-9, RISK-TL-DUPLICATE). The transfer page sends one key per submission, so a double click is sent once. Keys are kept in memory, like the day ledger. The README and `src/transfer-api.ts` say the API has no authentication on purpose, and what a real service would do (OWASP API1:2023) |
| 47 | ci: end to end gets a time limit too | Stage 3 · End to end has a time limit, like smoke: `timeout-minutes: 10` on the job, which takes under a minute, and `--global-timeout` of 2 minutes on the Playwright run, whose tests take a few seconds. A hung browser or server stops in minutes, not after GitHub's 6-hour default. `requirements/idempotent-transfers.md` is accepted, now that its code and tests are merged |
| 48 | ci: the Evidence job's name has no stage words | The mutation job is called `Evidence · mutation score ≥ 80% on changed code`. "Beside Stages 2–3" read as unclear; the README says when it runs instead: after Stage 1, at the same time as Stages 2 and 3. Only the gate is a required check, so no branch rule changes |
| 49 | test: property seeds and missing boundary tests | Property tests run with a fixed fast-check seed and 100 runs on every PR, and with a random seed and 20,000 runs each night in a workflow that is not a PR check; a failing input it finds becomes a permanent example. The properties take their answers from the requirement, not the code's formula, and the €10,000 maximum is a literal from REQ-TL-7. New boundary tests: €4,999.99 under the daily limit, €9,999.99 under the maximum, and customer ids of 0 and 1 characters |
| 50 | docs: the customer id rule and two "one cent under" examples | `requirements/customer-id.md` writes down REQ-TL-10, the customer id rule (1 to 40 lowercase letters, digits or dashes, else 400) that until now lived only in `src/transfer-api.ts` and its tests. The daily limit gains the example €4,999.99 with nothing sent (approved, €0.01 left) and the maximum gains €9,999.99 (approved), so each limit has an example just under it, as the tests in row 49 do. Next gains three fintech items: when "today" starts, a ledger invariant with reconciliation, and an audit trail; Later gains two transfers at the same moment |
| 51 | docs: requirement rows the decision table and state table found missing | REQ-TL-3 gains examples where an invalid amount would also go over the limit (half a cent with nothing left: `INVALID_AMOUNT`, the amount is checked first) and an amount that is not a number. REQ-TL-10 gains `ana-2`, a valid id with a digit and a dash. REQ-TL-9 says what a decided key gets with a body that fails the input checks: 400 before the key is looked at, nothing sent, and the key keeps its first answer; its examples add a repeat after a 422 and a reuse with an invalid customer id |
| 52 | test: order of checks, customer id partitions and key transitions | The decision for one transfer has a full decision table test, R1 to R8, and the examples table gains the half-a-cent and not-a-number rows, so swapping any two of the invalid, maximum and daily-limit checks fails a test. The same REQ-TL-10 partitions, `ana-2` included, run against `POST /transfers` and `GET /transfers/today`. REQ-TL-9 has tests over HTTP for a repeat after a 422, a decided key with a body that fails the input checks, a key not kept after a 400, a different body after a rejection and a different customer, and a model-based property with `fc.commands` that sends random sequences of keyed requests. The REQ-TL-1/2 property runs roomy and tight as two properties, so `fc.pre` on the tight side no longer throws away the roomy side's runs |
| 53 | ci: runs on main always finish, and a nightly full mutation run | Each run on `main` gets its own concurrency group, so a later merge no longer cancels or replaces it; PR runs still cancel the PR's older run. `nightly-full.yml` runs every test and Stryker on all the code it mutates each night and by hand, fails under the 80% bar and lists the surviving mutants; it is not a PR check. The e2e timing comment now comes from five runs: 29-58 s, median 35 s |
| 54 | ci: mutation evidence kept as an artifact, and a waiver needs a real approval | Evidence and the nightly full run upload `mutation-evidence-<run id>-<attempt>`, the score and every surviving mutant as JSON, pass or fail, kept 90 days; anything needed longer is exported elsewhere. In CI the login after "approved by" in a `Test removed:` or `Suppression added:` line must have an approving review on the PR, read from the GitHub API; locally the name isn't checked, and the output says so. A sole code owner can't approve their own waiver: on purpose here, and the only way past it is changing the ruleset itself, which has no bypass list. The README says the owner is the only code owner, and a real team needs a second approver |
| 55 | docs: a waiver on the owner's own PR has no admin bypass | Row 54 said the only way past a waiver on the owner's own PR was the ruleset's admin bypass, which GitHub records. The live ruleset has no bypass list, so the only way past is changing the ruleset itself. Corrected in AGENTS.md, the README, the workflow comment and the check's message |
| 56 | docs: roadmap items for gaps the site's fintech and DORA pages found | Next 6: a scan for known vulnerabilities in dependencies. Later: a small load test, a "dependency down" scenario test, payment states beyond the idempotency key, cut-off times and business days, and a payment provider as the second service for contract tests |
| 57 | fix: payment data scan finds IBANs before punctuation and cards next to short numbers (#64) | An IBAN is found right before punctuation, in JSON, CSV rows and string literals; a card number is found next to a date, CVV, expiry date or other short number, and in groups split by a dot. The layouts it still misses are listed in `scripts/payment-data.mjs` |
| 58 | feat: payment reference on transfers (#65) | `requirements/payment-reference.md` (REQ-TL-11 to REQ-TL-15): an optional reference of up to 140 characters from the EPC Latin set, checked before the daily limit and part of the body for idempotency. Tests were generated from the requirement before the code, then reviewed |
| 59 | fix: a waiver needs a code owner's approval, and every Quality gates job has a time limit (#66) | In CI, the login named on a `Test removed:` or `Suppression added:` line must be a user in the base branch's CODEOWNERS and have an approving review. Every job in `quality.yml` sets `timeout-minutes`, and the timing comments match real runs |
| 60 | fix: patched cross-spawn and minimatch, and time limits on the Pages jobs (#67) | The lock file moves to cross-spawn 7.1.2 and minimatch 11.0.10, which closes four Dependabot alerts; both `pages.yml` jobs get a time limit |
| 61 | chore: add a Renovate configuration that fits the gate (#68) | `renovate.json`: npm updates wait 3 days, actions stay pinned to SHAs, non-major dev updates come grouped on Mondays, no automerge, and PR bodies have the sections `scripts/pr-description.mjs` requires. Closes Next item 2 |
| 62 | chore: Renovate follow-ups | Renovate's PR checklists use the template's code-owner wording, and `renovate.json` gets a CODEOWNERS entry |
| 63 | chore: Renovate holds TypeScript below 6.1 | Renovate's first major-update PR (#71, TypeScript 7) could not install: typescript-eslint supports only TypeScript `>=4.8.4 <6.1.0`, so Stage 1 failed. `renovate.json` now allows only versions below 6.1 until typescript-eslint supports newer ones, as the inspector lab does |

## Next

In the order they will be built. The first one closes the biggest gap between the strategy and this repo.

| # | Item | Why | Half of the strategy |
|---|---|---|---|
| 1 | Scheduled synthetic check | A Playwright check against the live dashboard every few hours; a failure opens an issue | Confirm it |
| 2 | When "today" starts | The daily limit resets at midnight, but the requirement leaves out which time zone and what happens on the two daylight-saving days. Off-by-one-hour resets are a common bug in payment limits. Open question for the requirement's owner: the rule itself, for example "the day starts at midnight Europe/Prague". Then boundary tests at 23:59:59 and 00:00:00, and on both daylight-saving days, with a fake clock | Prove it |
| 3 | Ledger invariant and reconciliation | A property test: over any sequence of transfers, what is left equals the limit minus the sum of approved transfers, and is never negative. A reconciliation check compares the day ledger with the list of transfers that were sent and reports every difference | Prove it |
| 4 | Audit trail | Every decision, approved or rejected, is recorded with its reason, and the record can only be added to. Tests check that a rejection is recorded too, and that no record can be changed or removed | Prove it |
| 5 | Known vulnerabilities in dependencies | Stage 0 checks that a new package exists, but not whether a package already in the lock file has a published vulnerability. A scan such as `npm audit` or OSV-Scanner fails the PR on a high-severity finding with a fix available, and lists the rest. DORA names vulnerability scans among its tests | Prove it |

## Later

Ideas worth doing once the above is in place. Each needs more than this repo has today.

- **Tiering per change.** Pick the gates from the Risk Tier of the files touched, not of the whole repo.
- **Contract tests.** Need a second service to agree a contract with, for example a stubbed payment provider: the provider's request and response shapes, error codes and webhooks.
- **Flaky test quarantine.** The pipeline spots a flaky test and proposes to quarantine it, for example by opening a PR or an issue. Quarantine is a skip, so a code owner approves it, as for any skipped test, and it names an owner and an end date to fix the test by.
- **AI Advisor.** An AI reviewer that comments on PRs, checked against a set of known good and bad PRs before anyone relies on it. It advises; a person still approves.
- **Canary release.** Send a small share of real traffic to a new version and roll back on errors. Needs a real deployment.
- **Accessibility checks.** Run @axe-core/playwright on the transfer page in Stage 3, the end-to-end tests, so a missing label or poor contrast fails the PR.
- **Two transfers at the same moment.** Two requests that together go over the limit must not both be approved. Out of scope while the demo handles one request at a time; it matters once requests can overlap, for example with a database and more than one server.
- **More browsers.** Add Firefox and WebKit to the e2e projects once customers use them enough to justify the extra CI time.
- **Count reviewable lines.** The PR size check already skips lock files and reports. Table-style test data and docs could count for less than logic, so a PR isn't split along a bad seam, such as code apart from its tests, just to get under 400.
- **Test the PR size limit on real data.** Once the dashboard has real PRs, chart size against time to first review and to merge. If the curve bends well before or after 400, move the limit in `quality.yml`.
- **A small load test.** A short run against the transfer API that fails when the 95th-percentile response time or the error rate goes over a stated budget. DORA names performance testing among its tests.
- **A "dependency down" scenario test.** The provider or the database is slow or unavailable: the transfer is refused or queued with a clear error, never approved twice or lost. DORA names scenario-based tests.
- **Payment states beyond the idempotency key.** A transfer moves through states such as pending, settled, failed and reversed. Test every allowed move, every forbidden one, and a reversal after settlement.
- **Cut-off times and business days.** A transfer after the bank's cut-off time, or on a weekend or bank holiday, settles on the next business day. Builds on "When today starts".

## Not planned

- **Code coverage as a gate.** Coverage shows what ran, not what was checked. Mutation score is the gate instead.
- **An AI reviewer that approves or merges on its own.** A person approves every Tier 1 change, as here. Auto-merge, where the strategy allows it, rests on deterministic gates and service health, never on an AI verdict.
