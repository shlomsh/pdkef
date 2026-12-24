#!/usr/bin/env node
/**
 * Deletes the `claude/*` branches cloud sessions leave on GitHub: they push one as a backup and
 * their proxy refuses to delete it. Run nightly by .github/workflows/prune-branches.yml.
 *
 * node scripts/prune-merged-branches.mjs [--dry-run]
 *
 * A branch goes only when main already has every commit on it and nobody pushed to it for 24
 * hours. Anything unknown (no push time, an API error) keeps the branch.
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const PREFIX = 'refs/remotes/origin/';
const QUIET_MS = 24 * 60 * 60 * 1000;

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

/** Why a branch stays, or null when it can go. `lastPush` is an ISO time, or null if unknown. */
export function keepReason({ name, merged, lastPush }, now = Date.now()) {
  if (!name.startsWith('claude/')) return 'not a claude/ branch';
  if (!merged) return 'has commits main does not';
  const pushed = Date.parse(lastPush ?? '');
  if (Number.isNaN(pushed)) return 'last push time unknown';
  if (now - pushed < QUIET_MS) return 'pushed in the last 24 hours';
  return null;
}

/** The newest push to a branch, from GitHub: a commit's own date can be older than its push. */
function lastPushOf(name) {
  try {
    const ref = encodeURIComponent(`refs/heads/${name}`);
    const path = `repos/${process.env.GITHUB_REPOSITORY}/activity?ref=${ref}&per_page=1`;
    return execFileSync('gh', ['api', path, '--jq', '.[0].timestamp // empty'], { encoding: 'utf8' }).trim() || null;
  } catch (error) {
    console.error(`${name}: could not read its activity: ${error.message}`);
    return null;
  }
}

function main() {
  if (git('rev-parse', '--is-shallow-repository') === 'true') throw new Error('needs a full clone to tell what is merged');
  const dryRun = process.argv.includes('--dry-run');
  const refs = (...filter) => git('for-each-ref', '--format=%(refname) %(objectname)', ...filter, `${PREFIX}claude/`)
    .split('\n').filter(Boolean).map((line) => line.split(' '));
  const merged = new Set(refs('--merged', `${PREFIX}main`).map(([ref]) => ref));
  for (const [ref, sha] of refs()) {
    const name = ref.slice(PREFIX.length);
    const reason = keepReason({ name, merged: merged.has(ref), lastPush: merged.has(ref) ? lastPushOf(name) : null });
    if (reason) {
      console.log(`keep    ${name}: ${reason}`);
      continue;
    }
    // The lease makes GitHub refuse if somebody pushed since the check.
    if (!dryRun) git('push', `--force-with-lease=refs/heads/${name}:${sha}`, 'origin', `:refs/heads/${name}`);
    console.log(`${dryRun ? 'would delete' : 'deleted'} ${name} (was ${sha})`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
