import { describe, expect, it } from 'vitest';
import { chunkFileName } from './chunkFileName.ts';

const err = (message: string, extra: Partial<Error> = {}) => Object.assign(new TypeError(message), extra);

describe('chunkFileName (PDK-158)', () => {
  it.each([
    ['Chromium fetch failure', err('Failed to fetch dynamically imported module: https://pdkef.com/_astro/RedactWorkspace.Bx12ab_C.js'), 'RedactWorkspace.Bx12ab_C.js'],
    ['a query suffix', err('Failed to fetch dynamically imported module: https://pdkef.com/_astro/A.Bx12.js?v=1'), 'A.Bx12.js'],
    ['a hash suffix', err('x https://pdkef.com/_astro/A.Bx12.js#top'), 'A.Bx12.js'],
    ['a shared folder', err('Failed to fetch dynamically imported module: https://pdkef.com/shared/pdf-lib.js'), 'pdf-lib.js'],
    ['a site folder .mjs', err('https://pdkef.com/site/x.mjs'), 'x.mjs'],
    ['another host under /_astro/', err('https://cdn.example.org/_astro/B.js'), 'B.js'],
    ['a URL in the stack only', err('boom', { stack: 'TypeError: boom\n    at https://pdkef.com/_astro/S.1.js:1:2' }), 'S.1.js'],
    ['a cause-wrapped error', err('wrapper', { cause: err('Failed to fetch dynamically imported module: https://pdkef.com/_astro/C.js') }), 'C.js'],
    ['Safari, no URL', err('Importing a module script failed.'), undefined],
    ['a SyntaxError', new SyntaxError("Unexpected token '<'"), undefined],
    ['a path outside our folders', err('https://pdkef.com/user/secret.js'), undefined],
    ['a blob URL', err('blob:https://pdkef.com/_astro/A.js'), undefined],
    ['a data URL', err('data:text/javascript,/_astro/A.js'), undefined],
    ['a non-script file', err('https://pdkef.com/_astro/A.css'), undefined],
    ['a non-error', 'https://pdkef.com/_astro/A.js', undefined],
    ['null', null, undefined],
  ])('%s', (_label, error, expected) => {
    expect(chunkFileName(error)).toBe(expected);
  });
  it('survives a cause cycle', () => {
    const a = err('a') as Error & { cause?: unknown };
    const b = err('b', { cause: a });
    a.cause = b;
    expect(chunkFileName(a)).toBeUndefined();
  });
});
