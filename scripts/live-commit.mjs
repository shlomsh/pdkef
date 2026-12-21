#!/usr/bin/env node
// Prints the commit pdkef.com is serving, or an empty line when it cannot be read (PDK-184).
//
// vercel.json's `ignoreCommand` hands it to change-scope.mjs, which skips the build of a push that is all docs
// since that commit. Not VERCEL_GIT_PREVIOUS_SHA: production waits for `ci-green`, so the last build may never have
// gone live, and a docs push on top of it would skip its own build and leave the code behind for good.
// An empty line means "build": change-scope.mjs has no base and nothing is docs-only.
//
// The commit comes from the `Server-Timing: build;desc="<sha7>"` header middleware.ts sends on every page.
// Runs before npm install, so plain node.
import { isEntry } from './is-entry.mjs';

const SITE = 'https://pdkef.com/';

export function commitFromHeader(header) {
  return /(?:^|,)\s*build;desc="([0-9a-f]{7,40})"/.exec(header ?? '')?.[1] ?? '';
}

export async function liveCommit(request = () => fetch(SITE, { method: 'HEAD', signal: AbortSignal.timeout(10_000) })) {
  try {
    return commitFromHeader((await request()).headers.get('server-timing'));
  } catch {
    // expected: offline or slow; an unknown live commit means the build runs
    return '';
  }
}

if (isEntry(import.meta.url)) console.log(await liveCommit());
