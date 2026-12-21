import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { commitFromHeader, liveCommit } from './live-commit.mjs';

describe('live-commit', () => {
  it('reads the commit out of the Server-Timing header the site sends', () => {
    expect(commitFromHeader('build;desc="77358c0"')).toBe('77358c0');
    expect(commitFromHeader('cache;dur=1, build;desc="77358c0", edge;dur=2')).toBe('77358c0');
  });

  it.each([null, '', 'build;desc=""', 'build;desc="$(rm -rf)"', 'cache;desc="77358c0"'])('is empty for %s', (header) => {
    expect(commitFromHeader(header)).toBe('');
  });

  it('is empty when the site cannot be read, so the build runs', async () => {
    expect(await liveCommit(async () => { throw new Error('offline'); })).toBe('');
    expect(await liveCommit(async () => new Response(null, { status: 403 }))).toBe('');
    expect(await liveCommit(async () => new Response(null, { headers: { 'server-timing': 'build;desc="77358c0"' } }))).toBe('77358c0');
  });

  // PDK-184: against the last build Vercel made, a docs push after a held or failed code push
  // skipped its own build, and the code never went live.
  it('is what the Vercel skip compares with, never the last build', () => {
    const { ignoreCommand } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
    expect(ignoreCommand).toContain('--base "$(node scripts/live-commit.mjs)"');
    expect(ignoreCommand).not.toContain('VERCEL_GIT_PREVIOUS_SHA');
    expect(ignoreCommand.length).toBeLessThanOrEqual(256);
  });
});
