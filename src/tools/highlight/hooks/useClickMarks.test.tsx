import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useClickMarks } from './useClickMarks.ts';

let host: HTMLElement | null = null;
let clicks: ReturnType<typeof useClickMarks>;
const overlayRef: { current: HTMLElement | null } = { current: null };
const dispatch = vi.fn();

function Probe() {
  clicks = useClickMarks({
    overlayRef, pageIndex: 0, geometry: undefined, elements: [],
    marker: { color: 'yellow', style: 'highlight', opacity: 1 } as never,
    textRuns: () => [],
    getPointerPercent: (e: MouseEvent | TouchEvent) => ({ x: (e as MouseEvent).clientX / 10, y: (e as MouseEvent).clientY / 10 }),
    directionAt: () => 'ltr',
    dispatch, logAction: vi.fn(), setAnnouncement: vi.fn(), onMark: vi.fn(),
  });
  return null;
}

// A 300 x 400 px white page with a line of two words; the click is on the first word (page 10%, 10%, pixel 30, 40).
const textCanvas = () => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 300, height: 400 });
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 300, 400);
  ctx.fillStyle = '#000000';
  for (const [x, w] of [[20, 40], [66, 64]]) ctx.fillRect(x, 33, w, 14);
  return canvas;
};

/** A page wrapper holding a soft copy, then the page's canvas if given, then the overlay; double-clicks the word. */
function doubleClick(pageCanvas?: HTMLCanvasElement, copied = true) {
  host = document.createElement('div');
  document.body.append(host);
  act(() => render(<Probe />, host!));
  const wrapper = document.createElement('div');
  const copy = document.createElement('div');
  copy.setAttribute('data-page-copy', '');
  if (copied) copy.append(textCanvas());
  const overlay = document.createElement('div');
  wrapper.append(copy, ...(pageCanvas ? [pageCanvas] : []), overlay);
  host.append(wrapper);
  overlayRef.current = overlay;
  clicks.beginPress();
  overlay.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2, clientX: 100, clientY: 100 }));
}

afterEach(() => {
  if (host) { act(() => render(null, host!)); host.remove(); host = null; }
  dispatch.mockClear(); vi.clearAllMocks();
});

describe('useClickMarks beside a soft copy of the page', () => {
  it('a double-click on a page still being drawn under its copy lays no mark', () => {
    doubleClick(textCanvas());
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('marks the word once the copy is gone', () => {
    doubleClick(textCanvas(), false);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'ADD_ELEMENT' }));
  });

  it('a double-click on a page that is only a copy lays no mark', () => {
    doubleClick();
    expect(dispatch).not.toHaveBeenCalled();
  });
});
