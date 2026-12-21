// @vitest-environment jsdom
// @vitest-environment-options { "userAgent": "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
import { options } from 'preact';
import { expect, it } from 'vitest';

// PDK-173: ten test files set their own user agent, so the setup cannot tell jsdom by `navigator.userAgent`.
// Both jsdom-only parts of the setup must still be in place here.
it('filters jsdom’s known errors in a file that sets its own user agent', () => {
  const { jsdom } = globalThis as { jsdom?: { virtualConsole: { listeners(event: string): Array<{ name: string }> } } };
  expect(navigator.userAgent).not.toContain('jsdom');
  expect(jsdom?.virtualConsole.listeners('jsdomError').map((listener) => listener.name)).toEqual(['knownJsdomErrorFilter']);
});

it('cancels Preact’s after-paint flushes at the end of a file that sets its own user agent', () => {
  expect(options.requestAnimationFrame?.name).toBe('schedule');
});
