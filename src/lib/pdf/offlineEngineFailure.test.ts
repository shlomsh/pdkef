import { describe, expect, it } from 'vitest';
import { isOfflineEngineFailure } from './offlineEngineFailure.ts';

// MEM-44: a chunk-load failure with no connection means the PDF engine was never fetched, not that the file is bad.
describe('isOfflineEngineFailure', () => {
  it.each([
    ['Chrome', 'Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js'],
    ['Safari', 'Importing a module script failed.'],
    ['Firefox', 'error loading dynamically imported module: https://pdkef.com/_astro/pdf.js'],
  ])('%s wording: true offline, false online', (_browser, message) => {
    expect(isOfflineEngineFailure(new TypeError(message), false)).toBe(true);
    expect(isOfflineEngineFailure(new TypeError(message), true)).toBe(false);
  });

  it('a damaged-PDF error stays a bad file offline', () => {
    expect(isOfflineEngineFailure(Object.assign(new Error('Invalid PDF structure.'), { name: 'InvalidPDFException' }), false)).toBe(false);
  });

  it('a chunk failure wrapped by a tool (cause chain) is still the engine', () => {
    const chunk = new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf-lib.js');
    const wrapped = new Error('This file could not be unlocked. It may be damaged.', { cause: new Error('open', { cause: chunk }) });
    expect(isOfflineEngineFailure(wrapped, false)).toBe(true);
    expect(isOfflineEngineFailure(wrapped, true)).toBe(false);
  });

  it('a cause chain that loops ends', () => {
    const a: Error & { cause?: unknown } = new Error('a');
    a.cause = a;
    expect(isOfflineEngineFailure(a, false)).toBe(false);
  });

  it('non-errors are never the engine', () => {
    expect(isOfflineEngineFailure(null, false)).toBe(false);
  });
});
