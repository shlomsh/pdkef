import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import { useOldBrowser } from './useOldBrowser.ts';

afterEach(() => vi.restoreAllMocks());

it('says nothing on the first render, then names a browser too old for the PDF library', () => {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's user agent is fixed, an old Chrome one stands for that browser
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/80.0.0.0 Safari/537.36');
  const seen: unknown[] = [];
  function Probe() { seen.push(useOldBrowser()); return null; }
  act(() => render(<Probe />, document.createElement('div')));
  expect(seen[0]).toBeNull();
  expect(seen.at(-1)).not.toBeNull();
});
