import { describe, expect, it } from 'vitest';
import { isChunkLoadFailure } from './chunkLoadFailure.ts';

describe('isChunkLoadFailure', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://pdkef.com/_astro/a.js',
    'Importing a module script failed.',
    'error loading dynamically imported module: https://pdkef.com/_astro/a.js',
  ])('recognises %s', (message) => {
    expect(isChunkLoadFailure(new TypeError(message))).toBe(true);
  });

  // MEM-51: the guard's own error, and what each browser says when the old shared chunk has no guard export yet.
  it.each([
    'pdkef:chunk-interface-mismatch scan-late',
    "The requested module './tools-common.js' does not provide an export named 'pdkefIface'",
    "import not found: pdkefIface",
    "Importing binding name 'pdkefIface' is not found.",
  ])('recognises the interface guard failure %s', (message) => {
    expect(isChunkLoadFailure(new Error(message))).toBe(true);
    expect(isChunkLoadFailure(new SyntaxError(message))).toBe(true);
  });

  it('matches case-insensitively', () => {
    expect(isChunkLoadFailure(new Error('IMPORTING A MODULE SCRIPT FAILED'))).toBe(true);
  });

  it('ignores ordinary errors and non-errors', () => {
    expect(isChunkLoadFailure(new TypeError('x is not a function'))).toBe(false);
    expect(isChunkLoadFailure(new Error('Failed to fetch'))).toBe(false);
    expect(isChunkLoadFailure('Importing a module script failed')).toBe(false);
    expect(isChunkLoadFailure(null)).toBe(false);
  });
});
