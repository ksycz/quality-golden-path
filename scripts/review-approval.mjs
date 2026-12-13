// Does the waiver line name someone who really approved the PR? Used by scripts/test-guard.mjs.
// The line "Test removed: <what and why>, approved by <name>" counts in CI only when <name> is a GitHub
// login with an APPROVED review on this PR. Reviews come from GitHub's REST API, "List reviews for a pull
// request", oldest first. Each login's latest review that isn't only a comment decides: an approval
// followed by "changes requested", or dismissed after a new push, no longer counts.

// The first word after "approved by", without a leading @ or trailing punctuation.
export function approverIn(line) {
  return line.match(/\bapproved by\s+@?([\w-]+)/i)?.[1];
}

// True when `name` (a login, @ and case ignored) has an approval standing among `reviews`.
export function hasApproved(name, reviews) {
  const login = name.replace(/^@/, '').toLowerCase();
  const states = reviews.filter((r) => r.user?.login?.toLowerCase() === login && r.state !== 'COMMENTED').map((r) => r.state);
  return states.at(-1) === 'APPROVED';
}

// Every review on the PR, from the GitHub API. Needs GITHUB_TOKEN with pull-requests: read.
export async function fetchReviews({ token, repository, pr, api = 'https://api.github.com' }) {
  const reviews = [];
  for (let page = 1; ; page++) {
    const res = await globalThis.fetch(`${api}/repos/${repository}/pulls/${pr}/reviews?per_page=100&page=${page}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status} when reading the PR's reviews`);
    const batch = await res.json();
    reviews.push(...batch);
    if (batch.length < 100) return reviews;
  }
}

// What a guard says about the line's approver. In CI (GITHUB_ACTIONS=true) the login must have a standing
// approval, and a missing token, repo or PR number, or an API error, fails: the gate never falls back to
// trusting the name. On a laptop there are no reviews to read, so it isn't checked, and the answer says so.
// Returns { ok, note }: ok false means the guard fails with the note.
export async function checkApprover(line, env = process.env) {
  const name = approverIn(line) ?? '';
  if (env.GITHUB_ACTIONS !== 'true') {
    return { ok: true, note: `The name is not checked against GitHub reviews here; in CI, ${name} must have approved the PR.` };
  }
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository, PR_NUMBER: pr, GITHUB_API_URL: api } = env;
  if (!token || !repository || !pr) {
    return { ok: false, note: "CI can't read the PR's reviews: it needs GITHUB_TOKEN with pull-requests: read, GITHUB_REPOSITORY and PR_NUMBER." };
  }
  let reviews;
  try {
    reviews = await fetchReviews({ token, repository, pr, api });
  } catch (error) {
    return { ok: false, note: `CI can't read the PR's reviews: ${error.message}.` };
  }
  if (!hasApproved(name, reviews)) {
    return {
      ok: false,
      note: `${name} has no approving review on this PR. After the review, re-run this check (or edit the description, which re-runs it). A sole code owner can't approve their own PR; past that, only a change to the ruleset itself, which has no bypass list.`,
    };
  }
  return { ok: true, note: `${name} approved this PR on GitHub.` };
}
