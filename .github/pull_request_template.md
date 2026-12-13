<!-- Title: Conventional Commits, e.g. "feat: …", "fix: …", "docs: …" -->

## What and why

<!-- One or two sentences. Over 1,000 changed lines? Add a line: Large PR: <why it can't be split> -->

## Tier 1 only

<!-- Required when the change touches code. Each line needs an answer; "None: <why>" counts. Docs-only changes may delete this section. -->

- **Requirement:** <!-- e.g. REQ-TL-1, link to requirements/… -->
- **Risks touched:** <!-- e.g. RISK-TL-BOUNDARY -->
- **Test intent:** <!-- In plain words: which behaviour the new tests prove, and how they would fail. -->

## How to test locally

```bash
npm ci          # install exact dependency versions
npm run gates   # run every gate CI runs, including mutation testing
```

<!-- Add the exact steps a reviewer can run to see this change work. Explored it by hand beyond the tests? Say what you tried and what you found. -->

## Not tested, and why

<!-- What this change leaves untested, by tests or by hand, and why: a risk you accept, a check that needs a tool we don't have. Nothing left out? Write "Nothing". -->

## Checklist

- [ ] No test was removed or weakened (or a code owner approves it in a GitHub review, and a line `Test removed: <what and why>, approved by <name>` names that code owner and records why)
- [ ] No check switched off by a comment (or a code owner approves it in a GitHub review, and a line `Suppression added: <what>: <why>, approved by <name>` names that code owner and records why)
- [ ] New dependencies named with a reason, one line each: `New dependency: <name>: <why it is needed>` (or none)
- [ ] Only synthetic data, no secrets
- [ ] Agent-written: yes / no, and who ran it
