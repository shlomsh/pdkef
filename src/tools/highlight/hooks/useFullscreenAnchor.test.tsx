import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { useRef } from 'preact/hooks';
import { useFullscreenAnchor } from './useFullscreenAnchor.ts';

const box = (top: number, height: number) => ({ left: 0, top, width: 300, height, right: 300, bottom: top + height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

/** Like the tool: the workspace only renders once the document's pages are known, after the hook first ran. */
function Tool({ ready, fullscreen }: { ready: boolean; fullscreen: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useFullscreenAnchor({ workspaceRef: ref, fullscreen, ready });
  return ready ? <div ref={ref} data-ws><div data-page-wrapper /></div> : null;
}

let host: HTMLElement | null = null;
afterEach(() => {
  if (host) act(() => render(null, host!));
  host?.remove();
  host = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('useFullscreenAnchor', () => {
  it('keeps the reader\'s place on the first entry, when the workspace appeared after the hook first ran', () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the hook records on the next frame; this runs it at once
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { run(0); return 1; });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: pairs with the frame stub above
    vi.stubGlobal('cancelAnimationFrame', () => {});
    host = document.createElement('div');
    document.body.appendChild(host);
    act(() => render(<Tool ready={false} fullscreen={false} />, host!));
    act(() => render(<Tool ready fullscreen={false} />, host!));

    const ws = host.querySelector<HTMLElement>('[data-ws]')!;
    const page = host.querySelector<HTMLElement>('[data-page-wrapper]')!;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout, so the boxes are given
    const wsBox = vi.spyOn(ws, 'getBoundingClientRect').mockReturnValue(box(0, window.innerHeight));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout, so the boxes are given
    const pageBox = vi.spyOn(page, 'getBoundingClientRect').mockReturnValue(box(-400, 1000));
    // Scrolled down the page in the normal view: the window's middle sits 78.4% of the way down the page.
    const middle = window.innerHeight / 2;
    window.dispatchEvent(new Event('scroll'));

    // In full screen the workspace scrolls, the page starts lower, and the view's middle is the workspace's.
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout, so the full-screen boxes are given
    wsBox.mockReturnValue(box(0, 800));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout, so the full-screen boxes are given
    pageBox.mockReturnValue(box(100, 1000));
    act(() => render(<Tool ready fullscreen />, host!));

    expect(ws.scrollTop).toBe(100 + (middle + 400) - 400);
  });
});
