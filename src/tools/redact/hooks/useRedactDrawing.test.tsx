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

  const dispatch = vi.fn();
  const add = vi.fn();

  function Probe() {
    ({ handlePointerDown } = useRedactDrawing({
      state: { tool: { activeStyle: 'whiteout', activeBlurStrength: 1 } } as RedactState,
      dispatch,
      setAnnouncement: vi.fn(),
      disarmTool: vi.fn(),
      brushKind: null,
      samplePage: () => '#ffffff',
      add,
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
    dispatch.mockReset();
    add.mockReset();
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

  describe('a press on a box that is there', () => {
    /** Presses `selector` inside a box, drags to `to`, lets go. */
    function press(selector: string, to: { x: number; y: number }, from = { x: 60, y: 60 }) {
      const page = document.createElement('div');
      page.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 400, right: 300, bottom: 400, x: 0, y: 0 } as DOMRect);
      page.innerHTML = `<div class="${styles['redact-box']}" data-redact-box-id="old"><i></i><b data-editor-resizer="e"></b><p data-editor-actions><button></button></p></div>`;
      page.firstElementChild!.getBoundingClientRect = () => ({ left: 50, top: 50, width: 100, height: 20, right: 150, bottom: 70, x: 50, y: 50 } as DOMRect);
      page.addEventListener('mousedown', (event) => handlePointerDown(event as never, 0));
      page.querySelector(selector)!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: from.x, clientY: from.y }));
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: to.x, clientY: to.y }));
      window.dispatchEvent(new MouseEvent('mouseup', { clientX: to.x, clientY: to.y }));
    }

    it('draws a new box over it', () => {
      press('i', { x: 180, y: 100 });
      expect(add).toHaveBeenCalledTimes(1);
      expect(add.mock.calls[0]![0]).toMatchObject([{ type: 'whiteout', left: 20, top: 15, width: 40, height: 10 }]);
      expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'BOX_SELECTED' }));
    });

    it('selects it when nothing was drawn', () => {
      press('i', { x: 60, y: 60 });
      expect(add).not.toHaveBeenCalled();
      expect(dispatch).toHaveBeenLastCalledWith({ type: 'BOX_SELECTED', id: 'old' });
    });

    it.each([
      ['a press that only came close, which Chrome gives to the box', { x: 60, y: 74 }, { x: 60, y: 74 }],
      ['a flat drag', { x: 60, y: 60 }, { x: 140, y: 60 }],
    ])('does not select it for %s', (_what, from, to) => {
      press('i', to, from);
      expect(add).not.toHaveBeenCalled();
      expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'BOX_SELECTED' }));
    });

    it.each([['a dot', 'b'], ['its toolbar', 'button']])('leaves %s of a selected box to that box', (_part, selector) => {
      press(selector, { x: 180, y: 100 });
      expect(add).not.toHaveBeenCalled();
      expect(dispatch).not.toHaveBeenCalled();
    });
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
