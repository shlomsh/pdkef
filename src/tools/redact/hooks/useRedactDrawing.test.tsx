import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useRedactDrawing from './useRedactDrawing.ts';
import type { RedactState } from '../state/redactState.ts';
import styles from '../PdfRedactTool.module.css';

// Native scrolling has to be cancelled by the page's own touchmove, and
// Chrome ignores preventDefault() from a passive listener, so both halves of
// that are pinned here: the listener is registered non-passive, and a drag
// that is drawing a box cancels its touchmove.
describe('useRedactDrawing - touch drag-draw', () => {
  let host: HTMLElement;
  let handlePointerDown!: ReturnType<typeof useRedactDrawing>['handlePointerDown'];

  function Probe() {
    ({ handlePointerDown } = useRedactDrawing({
      state: { tool: { activeStyle: 'whiteout', activeBlurStrength: 1 } } as RedactState,
      dispatch: vi.fn(),
      setAnnouncement: vi.fn(),
      disarmTool: vi.fn(),
      brushKind: null,
      samplePage: () => '#ffffff',
      measureBasis: () => null,
      add: vi.fn(),
      onDrawn: vi.fn(),
    }));
    return <div />;
  }

  const touchAt = (target: Element, x: number, y: number) => ({ identifier: 1, target, clientX: x, clientY: y });

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    act(() => render(<Probe />, host));
  });
  afterEach(() => {
    act(() => render(null, host));
    host.remove();
    vi.restoreAllMocks();
  });

  function startTouchDraw() {
    const overlay = document.createElement('div');
    overlay.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 400, right: 300, bottom: 400, x: 0, y: 0 } as DOMRect);
    const start = new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [touchAt(overlay, 30, 30)] as never });
    Object.defineProperty(start, 'currentTarget', { value: overlay });
    handlePointerDown(start as never, 0);
  }

  it('cancels the touchmove of a drag-drawn box so the page does not scroll under the finger', () => {
    startTouchDraw();
    const move = new TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: [touchAt(host, 90, 90)] as never });
    window.dispatchEvent(move);
    window.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [] }));

    expect(move.defaultPrevented).toBe(true);
  });

  it('starts a box beside one that is there, though the browser gives it a press that only came close', () => {
    const page = document.createElement('div');
    page.innerHTML = `<div class="${styles['redact-box']}"></div>`;
    const box = page.firstElementChild as HTMLElement;
    box.getBoundingClientRect = () => ({ left: 50, top: 50, width: 100, height: 10, right: 150, bottom: 60, x: 50, y: 50 } as DOMRect);
    const draws = (y: number) => {
      const start = new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [touchAt(box, 60, y)] as never });
      page.addEventListener('touchstart', (event) => handlePointerDown(event as never, 0), { once: true });
      box.dispatchEvent(start);
      window.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [] }));
      return start.defaultPrevented;
    };
    expect(draws(65)).toBe(true);
    expect(draws(55)).toBe(false);
    box.toggleAttribute('data-selected', true);
    expect(draws(65), 'the dots around a selected box').toBe(false);
  });

  it('registers the touchmove listener as non-passive, or the browser would ignore that cancel', () => {
    const add = vi.spyOn(window, 'addEventListener');
    try {
      startTouchDraw();
      window.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [] }));

      const touchmove = add.mock.calls.find(([type]) => type === 'touchmove');
      expect(touchmove?.[2]).toMatchObject({ passive: false });
    } finally {
      add.mockRestore();
    }
  });
});
