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
