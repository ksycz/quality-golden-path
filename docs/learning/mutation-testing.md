# Mutation testing

Learning note: what mutation testing tells us that green tests don't, told through one real case in this repo.

## The idea

Green tests say the code does what the tests check. They don't say whether the tests check **enough**. Coverage doesn't either: a line can run without any test caring what it does.

Mutation testing plays saboteur. [Stryker](https://stryker-mutator.io/) makes one small change to the code (a **mutant**: `every` → `some`, `&&` → `||`, a string → `""`) and runs the tests:

| Status | Means |
|---|---|
| Killed | a test went red: the tests caught the bug |
| Survived | every test stayed green: this bug could ship |
| No coverage | no test ran that line, as far as Stryker can see |

The score is killed ÷ all mutants. This repo's gate is **80% on changed code** (`quality.yml`). Each survivor asks: *if someone made this mistake, would we know?*

## The case: the agent command guard

The guard ([`.claude/hooks/command-guard.ts`](../../.claude/hooks/command-guard.ts)) had 49 green tests, a clean type check and a clean lint. The mutation gate reported "no source code changed", because Stryker then mutated only `src/`. (Since then `stryker.config.mjs` also mutates `.claude/hooks/` and `scripts/payment-data.mjs`, so the gate covers the guard on every PR that changes it.) So we ran it on the guard by hand:

```bash
npx stryker run --mutate .claude/hooks/command-guard.ts
```

**First run: 62%** (481 mutants: 296 killed, 147 survived, 35 no coverage, 3 timeouts). Under the bar.

What the survivors showed:

1. **A missing boundary that would delete `src`.** The rule blocks `rm -rf` unless *every* target is temporary. The mutant `every` → `some` survived, because every test had a single target, where both mean the same. With that bug, `rm -rf /tmp/x src` is allowed. Missing test: mixed targets.
2. **Variants written in the code but never tested:** `git reset --merge`, `docker-compose down -v`, `git restore -S`, `git push origin +main`, PR 9 as `#9` or a URL. Deleting any of them left every test green. Code is not proof; a test that fails without it is.
3. **Unchecked messages.** Only one rule's "why" and "instead" text was checked, so emptying the others went unnoticed.
4. **An invisible wrapper.** The part that turns a verdict into exit code 2 is tested by running the hook as a separate program, which Stryker can't see. Hard to test usually means two jobs in one place: deciding, and talking to the outside world.
5. **Equivalent mutants.** A few changes, such as in the line that decides "was I run directly or imported?", can't be observed by any test. That is one reason the bar is 80%, not 100%.

## What we changed

- **Tests:** from 49 to 119. New blocked rows for every variant the survivors pointed at, each with a safe twin (for example `gh pr edit 19` stays allowed while `gh pr edit 9` is blocked), mixed `rm` targets, and `rm -rf src/tmp/cache`, where "tmp" inside the project is not the temporary folder.
- **Every rule's message** is now checked: each blocked row asserts a reason and an "instead".
- **The hook's decision moved into `hookAnswer(input, branch)`**, which tests call directly. What's left in the wrapper only reads stdin, asks git for the branch and sets the exit code; it is still tested by running the hook as a separate program.

All 70 new rows passed on the first run: the guard already behaved correctly, it just had no tests proving it. Only the `hookAnswer` tests went red first, because the function didn't exist yet.

**Second run: 82.9%** (401 killed or timed out, 63 survived, 20 no coverage), over the 80% bar. What still survives:

- the input and output wrapper, tested only in a separate process Stryker can't see;
- equivalent mutants: shortcuts such as "not a `git` command, skip", whose removal changes nothing a test can observe, because the rule below rejects the command anyway;
- small parsing details, such as how many quote characters are stripped from a word.

None of them would let a destructive command through or block a safe one in any case we could name.

## In the cloud

Mutation testing is slow (hundreds of test runs), so teams run it on changed code in CI, as this repo does, or nightly across everything, and track the score per service. In this project it feeds the Risk Coverage metric on the dashboard.
