import { describe, expect, it } from 'vitest';
import { INJECT_ENV, cliEnv, listMaps, uploadEnv, injectArgs, labelledContentNamed } from './uploadErrorSymbols.mjs';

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

// Launch, 2026-12-15: a file named by its content (/_astro/) must never change after the build names it, or a
// device that saved it under that name keeps different bytes (the stale-copy wave of 2026-12-14). Labelling skips them.
describe('injectArgs', () => {
  it('labels the build but leaves every content-named /_astro/ file, and the bundler helper, alone', () => {
    expect(injectArgs('/d')).toEqual(['sourcemap', 'inject', '--directory', '/d', '--exclude', '**/_astro/**', '--exclude', '**/rolldown-runtime.js']);
  });
});

describe('labelledContentNamed', () => {
  it('names a content-named code file that carries a label, and nothing else', () => {
    expect(labelledContentNamed([
      { path: '_astro/page.worker-C2LN9ceA.js', text: 'x;//# chunkId=0193-abc' },
      { path: '_astro/pdfjsWorker-DHnIa5-s.js', text: '!function(){e._posthogChunkIds=1}();x' },
      { path: '_astro/camera.worker-B7mzj1Uf.js', text: 'plain code' },
      { path: 'shared/ui.js', text: 'x;//# chunkId=0193-abc' },
    ])).toEqual(['_astro/page.worker-C2LN9ceA.js', '_astro/pdfjsWorker-DHnIa5-s.js']);
  });
});
