import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorElement, HighlightElement } from '#editor/model/editorModel.ts';
import { resetScreen, setScreen } from '../../../test/support/screen.ts';
import PageHandle from './PageHandle.tsx';

const mark = (id: string, pageIndex: number): HighlightElement => ({ id, type: 'highlight', pageIndex, left: 10, top: 20, width: 30, height: 4, color: '#FFF34D', bands: [{ left: 0, top: 0, width: 100, height: 100 }] });

const TRACK = 588; // an 88px handle leaves 500px to move it in
let container: HTMLElement;
let workspace: HTMLElement;

/** Lays the pages out by hand: jsdom has no layout. Each page is 1000px and moves with the workspace's own scroll. */
function place(node: HTMLElement, box: () => { top: number; height: number }) {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout
  node.getBoundingClientRect = () => { const { top, height } = box(); return { top, height, bottom: top + height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }; };
}

/** The workspace scrolls as far as `end`. */
const sizeWorkspace = (end: number) => Object.defineProperties(workspace, { scrollHeight: { value: end + 500, configurable: true }, clientHeight: { value: 500, configurable: true } });

function mount({ pages = 11, fullscreen = true, elements = [] as EditorElement[], pageHeight = 1000, end = undefined as number | undefined } = {}) {
  const cards = Array.from({ length: pages }, (_, i) => {
    const card = document.createElement('div');
    place(card, () => ({ top: i * pageHeight - workspace.scrollTop, height: pageHeight }));
    return card;
  });
  sizeWorkspace(end ?? (pages - 1) * pageHeight + 500);
  act(() => render(<PageHandle pageRefs={{ current: cards }} numPages={pages} workspaceRef={{ current: workspace }} fullscreen={fullscreen} elements={elements} />, container));
  const track = container.querySelector<HTMLElement>('[data-page-handle]');
  const handle = container.querySelector<HTMLElement>('[role="slider"]');
  if (track && handle) {
    place(track, () => ({ top: 0, height: TRACK }));
    place(handle, () => ({ top: Number(track.style.getPropertyValue('--at') || 0) * 500, height: 88 }));
  }
  return { track, handle };
}
/** The same pages for a view that is drawn again. */
const cardsAt = (pages: number) => Array.from({ length: pages }, (_, i) => {
  const card = document.createElement('div');
  place(card, () => ({ top: i * 1000 - workspace.scrollTop, height: 1000 }));
  return card;
});
const scrollWorkspace = (top: number) => { workspace.scrollTop = top; workspace.dispatchEvent(new Event('scroll')); };
const mouse = (target: EventTarget, type: string, clientY: number) => act(() => { target.dispatchEvent(new MouseEvent(type, { clientY, button: 0, bubbles: true, cancelable: true })); });

beforeEach(() => {
  vi.useFakeTimers();
  workspace = document.createElement('div');
  container = document.createElement('div');
  workspace.append(container);
  document.body.append(workspace);
});
afterEach(() => { act(() => render(null, container)); workspace.remove(); resetScreen(); vi.useRealTimers(); });

describe('PageHandle', () => {
  it('is there only for a document of more than ten pages', () => {
    expect(mount({ pages: 10 }).handle).toBeNull();
    expect(mount({ pages: 11 }).handle).not.toBeNull();
  });

  it('outside full screen it is for touch only: a mouse has the browser\'s scroll bar', () => {
    expect(mount({ fullscreen: false }).handle).toBeNull();
    act(() => render(null, container));
    setScreen({ pointer: 'coarse', hover: 'none' });
    expect(mount({ fullscreen: false }).handle).not.toBeNull();
  });

  it('shows while the reader scrolls, says the page, and rests 1.5 seconds after', () => {
    const { track, handle } = mount();
    expect(track!.hasAttribute('data-shown')).toBe(false);
    scrollWorkspace(5000);
    expect(track!.hasAttribute('data-shown')).toBe(true);
    expect(handle!.getAttribute('aria-valuetext')).toBe('Page 6 of 11');
    expect(track!.style.getPropertyValue('--at')).toBe('0.5');
    vi.advanceTimersByTime(1400);
    scrollWorkspace(5100);
    vi.advanceTimersByTime(1400);
    expect(track!.hasAttribute('data-shown')).toBe(true);
    vi.advanceTimersByTime(200);
    expect(track!.hasAttribute('data-shown')).toBe(false);
  });

  it('a drag moves the document as it goes and lines the page up on release', () => {
    const { track, handle } = mount();
    mouse(handle!, 'mousedown', 20);
    mouse(window, 'mousemove', 20 + 262);
    expect(workspace.scrollTop).toBeCloseTo(5240);
    expect(track!.hasAttribute('data-dragging')).toBe(true);
    mouse(window, 'mouseup', 20 + 262);
    expect(workspace.scrollTop).toBe(5000);
    expect(track!.hasAttribute('data-dragging')).toBe(false);
  });

  it('a press with no move leaves the document where it is', () => {
    const { handle } = mount();
    scrollWorkspace(5300);
    mouse(handle!, 'mousedown', 280);
    mouse(window, 'mouseup', 280);
    expect(workspace.scrollTop).toBe(5300);
  });

  it('a press by a finger that is not quite still leaves it there too', () => {
    const { handle } = mount();
    scrollWorkspace(5300);
    mouse(handle!, 'mousedown', 280);
    mouse(window, 'mousemove', 283);
    mouse(window, 'mouseup', 283);
    expect(workspace.scrollTop).toBe(5300);
  });

  it.each([['ArrowDown', 6000], ['ArrowUp', 4000], ['PageDown', 10000], ['Home', 0], ['End', 10000]])('%s goes to a page', (key, top) => {
    const { handle } = mount();
    scrollWorkspace(5000);
    act(() => { handle!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
    expect(workspace.scrollTop).toBe(top);
  });

  it('shows one tick for each marked page', () => {
    const { track } = mount({ elements: [mark('a', 0), mark('b', 5), mark('c', 5)] });
    const ticks = [...track!.querySelectorAll<HTMLElement>('[data-page-tick]')];
    expect(ticks.map((tick) => tick.style.getPropertyValue('--place'))).toEqual(['0', '0.5']);
  });

  it('is put away with the view it was shown in, and stands at the page of the next one', () => {
    setScreen({ pointer: 'coarse', hover: 'none' });
    sizeWorkspace(10_500);
    const refs = { pageRefs: { current: cardsAt(11) }, workspaceRef: { current: workspace } };
    const view = (fullscreen: boolean) => {
      act(() => render(<PageHandle {...refs} numPages={11} fullscreen={fullscreen} elements={[]} />, container));
      return container.querySelector<HTMLElement>('[data-page-handle]')!;
    };
    view(true);
    scrollWorkspace(7000);
    expect(view(true).hasAttribute('data-shown')).toBe(true);
    expect(view(false).hasAttribute('data-shown')).toBe(false);
    workspace.scrollTop = 3000;
    expect(view(true).querySelector<HTMLElement>('[role="slider"]')!.getAttribute('aria-valuenow')).toBe('4');
  });

  it('stays at the end of a document of short pages, whose last page leaves most of the screen to the site under it', () => {
    setScreen({ pointer: 'coarse', hover: 'none' });
    const { track } = mount({ fullscreen: false, pageHeight: 240 });
    workspace.scrollTop = 10 * 240 - 100; // the last page stands 100px down and ends well above the middle of the screen
    act(() => { window.dispatchEvent(new Event('scroll')); });
    expect(track!.hasAttribute('data-shown')).toBe(true);
    workspace.scrollTop = 11 * 240 + 50; // and past it, among the questions under the tool, the handle has nothing to move
    act(() => { window.dispatchEvent(new Event('scroll')); });
    expect(track!.hasAttribute('data-shown')).toBe(false);
  });

  it('steps back from the end one page at a time, though the last pages share one screen', () => {
    const { handle } = mount({ pageHeight: 100, end: 750 });
    const press = (key: string) => act(() => { handle!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); workspace.dispatchEvent(new Event('scroll')); });
    press('End');
    expect(handle!.getAttribute('aria-valuenow')).toBe('11');
    const seen = [1, 2, 3, 4].map(() => { press('ArrowUp'); return handle!.getAttribute('aria-valuenow'); });
    expect(seen).toEqual(['10', '9', '8', '7']);
    expect(workspace.scrollTop).toBe(600);
  });

  it('leaves two fingers to the pinch', () => {
    const { track, handle } = mount();
    const finger = (clientY: number) => ({ identifier: clientY, target: handle!, clientX: 0, clientY }) as unknown as Touch;
    act(() => { handle!.dispatchEvent(new TouchEvent('touchstart', { touches: [finger(400), finger(20)], bubbles: true, cancelable: true })); });
    expect(track!.hasAttribute('data-dragging')).toBe(false);
  });
});
