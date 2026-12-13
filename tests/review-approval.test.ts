// The waiver line "Test removed: …, approved by <name>" counts only when <name> is a code owner, a user
// listed in .github/CODEOWNERS, with an APPROVED review on the PR (scripts/review-approval.mjs). Fixtures
// shaped like GitHub's "List reviews for a pull request" answer: oldest first, one entry per review.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { approverIn, checkApprover, hasApproved } from '../scripts/review-approval.mjs';

const review = (login: string, state: string) => ({ user: { login }, state });

describe('waiver approval: the named login has approved the PR', () => {
  it.each`
    case                                          | reviews                                                                       | approved
    ${'no review'}                                | ${[]}                                                                         | ${false}
    ${'an approved review by someone else'}       | ${[review('someone-else', 'APPROVED')]}                                       | ${false}
    ${'an approved review by the named login'}    | ${[review('qa-lead', 'APPROVED')]}                                            | ${true}
    ${'changes requested by the named login'}     | ${[review('qa-lead', 'CHANGES_REQUESTED')]}                                   | ${false}
    ${'approved, then changes requested'}         | ${[review('qa-lead', 'APPROVED'), review('qa-lead', 'CHANGES_REQUESTED')]}   | ${false}
    ${'changes requested, then approved'}         | ${[review('qa-lead', 'CHANGES_REQUESTED'), review('qa-lead', 'APPROVED')]}   | ${true}
    ${'approved, then only a comment'}            | ${[review('qa-lead', 'APPROVED'), review('qa-lead', 'COMMENTED')]}           | ${true}
    ${'an approval dismissed after a push'}       | ${[review('qa-lead', 'DISMISSED')]}                                           | ${false}
  `('$case: approved is $approved', ({ reviews, approved }) => {
    expect(hasApproved('qa-lead', reviews)).toBe(approved);
  });

  it('matches the login ignoring case and a leading @', () => {
    expect(hasApproved('@QA-Lead', [review('qa-lead', 'APPROVED')])).toBe(true);
  });
});

describe('waiver approval: the name read from the line', () => {
  it.each`
    line                                                               | name
    ${'merged two duplicate checks, approved by qa-lead'}             | ${'qa-lead'}
    ${'merged two duplicate checks, approved by @qa-lead.'}           | ${'qa-lead'}
    ${'merged two duplicate checks, approved by Katarzyna Example'}   | ${'Katarzyna'}
  `('reads "$name" from "$line"', ({ line, name }) => {
    expect(approverIn(line)).toBe(name);
  });
});

// In CI the login must also be a code owner: anyone who can read a public repo can leave an Approve review.
// CODEOWNERS is read from the base branch's trusted copy; here a file in a temp folder stands in for it,
// and GitHub's reviews answer is stood in for by a data: URL ("#" drops the path the script appends).
describe('waiver approval: in CI, the login that approved is a code owner', () => {
  let dir: string;
  let codeowners: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'qgp-codeowners-'));
    codeowners = join(dir, 'CODEOWNERS');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const owners = (text: string) => writeFileSync(codeowners, text);
  const ci = (reviews: unknown[]) => ({
    GITHUB_ACTIONS: 'true',
    GITHUB_TOKEN: 'synthetic-token',
    GITHUB_REPOSITORY: 'owner/repo',
    PR_NUMBER: '7',
    GITHUB_API_URL: `data:application/json,${encodeURIComponent(JSON.stringify(reviews))}#`,
  });
  const line = (name: string) => `merged two duplicate checks, approved by ${name}`;

  it('fails when the login approved but is not a code owner', async () => {
    owners('/tests/ @qa-lead\n');
    const result = await checkApprover(line('stranger'), ci([review('stranger', 'APPROVED')]), codeowners);
    expect(result.ok).toBe(false);
    expect(result.note).toContain('stranger is not a code owner');
  });

  it("passes when a code owner approved", async () => {
    owners('# The QA Guild\n/tests/   @qa-lead   @someone-else\n/scripts/ @qa-lead\n');
    const result = await checkApprover(line('qa-lead'), ci([review('qa-lead', 'APPROVED')]), codeowners);
    expect(result).toEqual({ ok: true, note: 'qa-lead approved this PR on GitHub and is a code owner.' });
  });

  it('fails when a code owner has not approved', async () => {
    owners('/tests/ @qa-lead\n');
    const result = await checkApprover(line('qa-lead'), ci([review('someone-else', 'APPROVED')]), codeowners);
    expect(result.ok).toBe(false);
    expect(result.note).toContain('qa-lead has no approving review on this PR');
  });

  it('never matches a team entry, and says teams are not resolved', async () => {
    // approverIn reads "@qa-guild/leads" as "qa-guild": the org name alone must not count as the team.
    owners('/tests/ @qa-guild/leads\n');
    const result = await checkApprover(line('@qa-guild/leads'), ci([review('qa-guild', 'APPROVED')]), codeowners);
    expect(result.ok).toBe(false);
    expect(result.note).toContain('qa-guild is not a code owner');
    expect(result.note).toContain('@org/team entries are not checked');
  });

  it('never matches a login that appears only in a comment or as a path', async () => {
    owners('# @stranger was an owner once\n/docs/@stranger/ @qa-lead\n');
    const result = await checkApprover(line('stranger'), ci([review('stranger', 'APPROVED')]), codeowners);
    expect(result.ok).toBe(false);
    expect(result.note).toContain('stranger is not a code owner');
  });

  it('fails when CODEOWNERS is missing, instead of trusting the name', async () => {
    const result = await checkApprover(line('qa-lead'), ci([review('qa-lead', 'APPROVED')]), codeowners);
    expect(result.ok).toBe(false);
    expect(result.note).toContain("CI can't read the code owners");
  });

  it('matches the code owner ignoring case and a leading @', async () => {
    owners('/tests/ @QA-Lead\n');
    const result = await checkApprover(line('@qa-LEAD'), ci([review('Qa-Lead', 'APPROVED')]), codeowners);
    expect(result.ok).toBe(true);
  });

  it('on a laptop, checks neither reviews nor code owners, and says so', async () => {
    const result = await checkApprover(line('qa-lead'), {}, codeowners);
    expect(result.ok).toBe(true);
    expect(result.note).toContain('not checked against GitHub reviews here, nor against CODEOWNERS');
    expect(result.note).toContain('qa-lead must be a code owner and have approved the PR');
  });
});
