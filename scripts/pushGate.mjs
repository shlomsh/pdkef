#!/usr/bin/env node
// Push gate: a push to main is refused unless the last `npm run check:push` passed on exactly the tree being
// pushed. Work pushed straight to main gets its first CI build there, so without this a size over its limit
// turns main red and holds every release (2026-12-25). check-push.mjs writes the record; the .githooks/pre-push
// hook runs this file's main. Other branches are never held.

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isEntry } from './is-entry.mjs';

export const RECORD_PATH = join('node_modules', '.cache', 'check-push-last.json');
const DELETED = /^0+$/;

// The tree a commit holds, so a reworded commit keeps its pass. null when git cannot say.
export function treeOf(cwd, commit = 'HEAD') {
  const r = spawnSync('git', ['rev-parse', '--verify', '--quiet', `${commit}^{tree}`], { cwd, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

export function recordGate(cwd, record) {
  const file = join(cwd, RECORD_PATH);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(record)}\n`);
}

// Pure. The commits a push sends to main, from the lines git gives a pre-push hook:
// `<local ref> <local sha> <remote ref> <remote sha>`.
export function commitsForMain(stdin) {
  return stdin.split('\n').map((line) => line.trim().split(/\s+/))
    .filter(([, sha, remoteRef]) => remoteRef === 'refs/heads/main' && !DELETED.test(sha))
    .map(([, sha]) => sha);
}

// Pure. The reason to refuse, or null.
export function refusal(record, tree) {
  if (tree && record?.verdict === 'PASS' && record.tree === tree) return null;
  const why = tree && record?.verdict === 'FAIL' && record.tree === tree ? 'check:push failed on this commit' : 'check:push has not passed on this commit';
  return `push to main refused: ${why}. In the worktree that holds it, commit everything, run npm run check:push, then push from there. If CI is already green on this commit, push with --no-verify.`;
}

function readRecord(cwd) {
  try {
    return JSON.parse(readFileSync(join(cwd, RECORD_PATH), 'utf8'));
  } catch {
    return null; // no record, or an unreadable one: not a pass
  }
}

function main(cwd) {
  for (const sha of commitsForMain(readFileSync(0, 'utf8'))) {
    const message = refusal(readRecord(cwd), treeOf(cwd, sha));
    if (message) {
      console.error(message);
      return 1;
    }
  }
  return 0;
}

if (isEntry(import.meta.url)) process.exit(main(process.cwd()));
