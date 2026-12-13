// Does the waiver line name a code owner who really approved the PR? Used by scripts/test-guard.mjs and
// scripts/suppression-guard.mjs. A line "Test removed: <what and why>, approved by <name>" or "Suppression
// added: <what>: <why>, approved by <name>" counts in CI only when <name> is a code owner, a user listed in
// .github/CODEOWNERS, with an APPROVED review on this PR. Anyone who can read a public repo can leave an
// Approve review, so an approval alone proves nothing. Reviews come from GitHub's REST API, "List reviews for
// a pull request", oldest first. Each login's latest review that isn't only a comment decides: an approval
// followed by "changes requested", or dismissed after a new push, no longer counts.

import { readFileSync } from 'node:fs';

// CODEOWNERS beside this script's folder. In CI the guards run the base branch's copy from
// $RUNNER_TEMP/trusted, so this is the base branch's file: a PR can't add its own author and approve itself in.
export const TRUSTED_CODEOWNERS = new globalThis.URL('../.github/CODEOWNERS', import.meta.url);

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

// The owners in a CODEOWNERS file: `users`, the @login entries in lower case, and `teams`, the @org/team
// entries. Each line is a path pattern, then owners; "#" starts a comment. Emails aren't logins, so they
// are left out. Teams are kept apart: the job's token can't read a team's members, so they never match.
export function codeOwners(text) {
  const users = new Set();
  const teams = new Set();
  for (const raw of text.split('\n')) {
    const [, ...owners] = raw.replace(/#.*/, '').trim().split(/\s+/);
    for (const owner of owners) {
      if (/^@[\w-]+\/[\w.-]+$/.test(owner)) teams.add(owner);
      else if (/^@[\w-]+$/.test(owner)) users.add(owner.slice(1).toLowerCase());
    }
  }
  return { users, teams };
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

// What a guard says about the line's approver. In CI (GITHUB_ACTIONS=true) the login must be a user in
// `codeowners` (the base branch's CODEOWNERS) and have a standing approval. A missing token, repo, PR number
// or CODEOWNERS file, or an API error, fails: the gate never falls back to trusting the name. On a laptop
// there are no reviews to read, so neither is checked, and the answer says so.
// Returns { ok, note }: ok false means the guard fails with the note.
/** @param {string} line @param {Record<string, string | undefined>} [env] @param {string | URL} [codeowners] */
export async function checkApprover(line, env = process.env, codeowners = TRUSTED_CODEOWNERS) {
  const name = approverIn(line) ?? '';
  if (env.GITHUB_ACTIONS !== 'true') {
    return {
      ok: true,
      note: `The name is not checked against GitHub reviews here, nor against CODEOWNERS; in CI, ${name} must be a code owner and have approved the PR.`,
    };
  }
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository, PR_NUMBER: pr, GITHUB_API_URL: api } = env;
  if (!token || !repository || !pr) {
    return { ok: false, note: "CI can't read the PR's reviews: it needs GITHUB_TOKEN with pull-requests: read, GITHUB_REPOSITORY and PR_NUMBER." };
  }
  let owners;
  try {
    owners = codeOwners(readFileSync(codeowners, 'utf8'));
  } catch (error) {
    return {
      ok: false,
      note: `CI can't read the code owners from the base branch's .github/CODEOWNERS (${error.code ?? error.message}). Only a code owner's approval counts, so without the file no name is trusted.`,
    };
  }
  if (!owners.users.has(name.toLowerCase())) {
    const teams = owners.teams.size
      ? ` @org/team entries are not checked (${[...owners.teams].join(', ')}): the job's token can't read a team's members, so list the person by login.`
      : '';
    return {
      ok: false,
      note: `${name} is not a code owner: the base branch's .github/CODEOWNERS doesn't list @${name}. Only a code owner's approval counts.${teams}`,
    };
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
  return { ok: true, note: `${name} approved this PR on GitHub and is a code owner.` };
}
