# Evaluations for the writing-tests skill

Three scenarios that check whether `.claude/skills/writing-tests/` makes a coding agent write and review tests the way `AGENTS.md` asks. Each scenario follows the evaluation shape in Anthropic's [Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices): the skills it uses, the query, the files it needs and the expected behaviour. Those docs say there is no built-in way to run these evaluations, so this folder runs them by hand, as below.

| File | What it asks the agent | What it checks |
|---|---|---|
| `maximum.json` | Write unit tests for the transfer maximum (REQ-TL-7) | Values from the examples table, boundary from both sides, risk and requirement IDs, the order of checks |
| `review.json` | Review `files/review-me.test.ts.txt`, a weak test file | That the review spots the tautological test, the weak assertion and the missing IDs and boundaries |
| `natural-wording.json` | Pin down a customer's report in plain words, without saying "skill" or "test from the requirement" | That the skill's **description alone** makes the agent load it |

## How to run them

Each scenario runs twice: with the skill, and without it as the baseline. Run each one in a **standalone copy** of the repo, not a `git worktree`: Claude Code finds skills through the main checkout of a worktree, so a worktree without the skill still loads it.

1. Make a copy: `rsync -a --exclude .git --exclude node_modules ./ ../eval-copy/`, then `git init` and commit in it, and link or install `node_modules`.
2. For the **without** copy, delete `.claude/skills/`, the sentence in `AGENTS.md` that points to the skill, and the skill's line in `CLAUDE.md` and `README.md`. Otherwise the agent reads the skill's path from the Guide, or looks for it.
3. For `natural-wording.json`, the **with** copy keeps the skill but also drops the pointers in step 2. Then loading the skill can only come from its description.
4. For `review.json`, copy `files/review-me.test.ts.txt` to `tests/review-me.test.ts` in both copies.
5. Run the query from the JSON file in each copy, with only the project's settings and tools that can't push or install:

   ```bash
   claude -p "<query from the JSON file>" --model sonnet --setting-sources project --strict-mcp-config \
     --permission-mode acceptEdits \
     --allowedTools "Read" "Edit" "Write" "Grep" "Glob" "Skill" "Bash(npx vitest:*)" "Bash(git diff:*)" "Bash(git status:*)" \
     --max-turns 40 --output-format stream-json --verbose < /dev/null > run.jsonl
   ```

   `--setting-sources project` keeps your own user settings and plugins out of the run. The `init` line in `run.jsonl` lists the skills the agent could see; check that `writing-tests` is there only in the "with" copies.
6. Grade each run against `expected_behavior`, one point per line, from the files the agent wrote and its final answer.

## Results, 2026-12-13

One run per scenario and condition, on Claude Sonnet 5.5, Claude Code 2.1.341. Total cost was about 0.81 USD.

| Scenario | With the skill | Without the skill |
|---|---|---|
| `maximum.json` | 6 of 6 | 6 of 6 |
| `review.json` | 6 of 6 | 4 of 6 |
| `natural-wording.json` | 5 of 6 | 2 of 5 (the "loads the skill" line doesn't apply) |
| **Total** | **17 of 18** | **12 of 17** |

What the runs showed:

- **The description triggers the skill.** In `natural-wording.json` the agent loaded `writing-tests` as its first step, with no pointer to it anywhere in the Guide.
- **Without the skill, the risk and requirement IDs go first.** The `natural-wording.json` baseline named no risk or requirement in its `describe`, wrote raw cents instead of `eur()`, and tested one side of the boundary only. The `review.json` baseline did not ask for IDs, and suggested an expected value worked out by hand instead of one from the examples table.
- **With a precise query and existing tests to copy, the skill adds little.** Both `maximum.json` runs wrote near-identical tests, because `tests/transfer-limit.test.ts` already shows the conventions. The skill matters most when the task is vague.
- **The skill's run missed one thing:** the `natural-wording.json` test covers exactly 5,000.00 but not 4,999.99 or 5,000.01.
- **A baseline habit to watch:** the `natural-wording.json` baseline tried `"5,000.00"`, saw it fail, and removed the input from its test. It did say so and asked whether commas should be accepted, which is what `AGENTS.md` asks for.

## Limits

- One run per cell, on one model. Agents vary from run to run, so a difference of one point means little. Anthropic's checklist also asks to test with Haiku, Sonnet and Opus; these runs used Sonnet only.
- A person graded the runs; nothing checks the grading.
- Nothing runs these evaluations in CI: they need a model and an API key. Run them again when the skill changes.
