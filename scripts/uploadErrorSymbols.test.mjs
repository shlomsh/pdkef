import { describe, expect, it } from 'vitest';
import { INJECT_ENV, cliEnv, listMaps, uploadEnv } from './uploadErrorSymbols.mjs';

const full = { POSTHOG_CLI_API_KEY: 'phx_real', POSTHOG_CLI_PROJECT_ID: '12', POSTHOG_CLI_HOST: 'https://eu.posthog.com' };

describe('uploadEnv', () => {
  it('returns the three credentials when all are set', () => {
    expect(uploadEnv({ ...full, OTHER: 'x' })).toEqual(full);
  });
  it.each(Object.keys(full))('returns null when %s is missing or blank', (key) => {
    expect(uploadEnv({ ...full, [key]: undefined })).toBeNull();
    expect(uploadEnv({ ...full, [key]: '  ' })).toBeNull();
  });
  it('returns null for an empty environment', () => {
    expect(uploadEnv({})).toBeNull();
  });
});

describe('listMaps', () => {
  it('keeps only .map files, sorted', () => {
    expect(listMaps(['index.html', 'shared/site.js', 'shared/site.js.map', '_astro/a.js.map'])).toEqual(['_astro/a.js.map', 'shared/site.js.map']);
  });
});

describe('INJECT_ENV', () => {
  it('is a fixed placeholder that never names a real project', () => {
    expect(INJECT_ENV.POSTHOG_CLI_API_KEY).toMatch(/^phx_/);
    expect(INJECT_ENV.POSTHOG_CLI_HOST).toBe('http://127.0.0.1:9');
  });
});

describe('cliEnv', () => {
  it('passes only PATH, a throwaway HOME and the given settings, never a CI commit variable', () => {
    const env = cliEnv({ PATH: '/bin', HOME: '/Users/me', VERCEL_GIT_COMMIT_SHA: 'abc', GITHUB_SHA: 'def', POSTHOG_CLI_API_KEY: 'phx_real' }, INJECT_ENV, '/tmp/x');
    expect(env).toEqual({ PATH: '/bin', HOME: '/tmp/x', ...INJECT_ENV });
  });
});
