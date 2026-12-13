// The waiver line "Test removed: …, approved by <name>" counts only when <name> is a GitHub login with an
// APPROVED review on the PR (scripts/review-approval.mjs). Fixtures shaped like GitHub's
// "List reviews for a pull request" answer: oldest first, one entry per review.
import { describe, expect, it } from 'vitest';
import { approverIn, hasApproved } from '../scripts/review-approval.mjs';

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
