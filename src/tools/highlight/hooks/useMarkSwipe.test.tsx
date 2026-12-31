import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startHighlightSwipe } from '#editor-ui/highlight/highlightSwipeGesture.ts';
import { createSwipeReader } from '#lib/pageLayout/swipeReader.ts';
import { useMarkSwipe } from './useMarkSwipe.ts';

// Spy-through: the real swipe gesture runs on the real events; the spy shows what the hook handed it.
vi.mock('#editor-ui/highlight/highlightSwipeGesture.ts', { spy: true });
// Spy-through: the real reader reads the page canvas each test draws; the spy shows who asked for one.
vi.mock('#lib/pageLayout/swipeReader.ts', { spy: true });

let container: HTMLElement | null = null;
let handler: (event: PointerEvent) => void;
const dispatch = vi.fn();
const onPress = vi.fn();
const logAction = vi.fn();
const setAnnouncement = vi.fn();
let armed = true;
let pageGeometry: { width: number; height: number } | undefined;
let marker: Record<string, unknown> = { color: 'yellow', style: 'highlight', opacity: 1 };
let textDirection: 'ltr' | 'rtl' | undefined;
let fallbackDirection: 'ltr' | 'rtl' = 'ltr';
// The page canvas a touch press sits beside (its workspace's child); none: nothing to read.
let pageCanvas: HTMLCanvasElement | undefined;
// The soft copy of a page, in the DOM before the page's own canvas; none: the page has no copy.
let pageCopy: HTMLCanvasElement | undefined;
// A 300 x 400 px page, white; with `text` a line of two words under the press (page 10%, 10%, which is pixel 30, 40).
const pageWith = (text: boolean) => {
  const canvas = document.createElement('canvas');
  canvas.width = 300;
  canvas.height = 400;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 300, 400);
  ctx.fillStyle = '#000000';
  if (text) for (const [x, w] of [[20, 40], [66, 64]]) ctx.fillRect(x, 33, w, 14);
  return canvas;
};
const onTheText = () => { pageCanvas = pageWith(true); };
const offTheText = () => { pageCanvas = pageWith(false); };

function Probe() {
  handler = useMarkSwipe({
    pageIndex: 0, geometry: pageGeometry as never, elements: [],
    marker: marker as never,
    armed,
    getPointerPercent: (e: MouseEvent | TouchEvent) => ({ x: (e as MouseEvent).clientX / 10, y: (e as MouseEvent).clientY / 10 }),
    directionAt: () => fallbackDirection,
    textDirectionAt: () => textDirection,
    dispatch, logAction, setAnnouncement,
    clicks: { beginPress: vi.fn(), inkStarted: vi.fn(), noteSwipeAction: vi.fn() } as never,
    onPress, onInk: vi.fn(),
  });
  return null;
}

function mount() {
  container = document.createElement('div');
  act(() => render(<Probe />, container!));
}

function press(x = 100, y = 100) {
  const target = document.createElement('div');
  handler({ button: 0, pointerType: 'mouse', clientX: x, clientY: y, target, currentTarget: target } as unknown as PointerEvent);
}

function pressTouch(x = 100, y = 100) {
  const workspace = document.createElement('div');
  workspace.setAttribute('data-workspace', '');
  workspace.scrollLeft = 50;
  const target = document.createElement('div');
  workspace.append(target);
  if (pageCopy) {
    const copy = document.createElement('div');
    copy.setAttribute('data-page-copy', '');
    copy.append(pageCopy);
    workspace.append(copy);
  }
  if (pageCanvas) workspace.append(pageCanvas);
  handler({ button: 0, pointerType: 'touch', clientX: x, clientY: y, target, currentTarget: target } as unknown as PointerEvent);
  return workspace;
}

const move = (x: number, y: number) => window.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y }));

afterEach(() => {
  // a swipe still going when its test ends would carry its release into the next test
  window.dispatchEvent(new MouseEvent('mouseup')); window.dispatchEvent(new Event('touchend'));
  pageCanvas = undefined;
  pageCopy = undefined;
  pageGeometry = undefined;
  textDirection = undefined;
  fallbackDirection = 'ltr';
  armed = true;
  if (container) { act(() => render(null, container!)); container.remove(); container = null; }
  dispatch.mockClear(); onPress.mockClear(); logAction.mockClear(); setAnnouncement.mockClear(); vi.restoreAllMocks();
});

describe('useMarkSwipe second finger', () => {
  it('a non-primary touch pointer never marks and never begins a press', () => {
    mount();
    const target = document.createElement('div');
    handler({ button: 0, pointerType: 'touch', isPrimary: false, clientX: 100, clientY: 100, target, currentTarget: target } as unknown as PointerEvent);
    move(150, 100);
    window.dispatchEvent(new TouchEvent('touchmove', { touches: [{ clientX: 150, clientY: 100 } as Touch] }));
    expect(dispatch).not.toHaveBeenCalled();
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('READ-11: the swiped mark carries the pen stroke', () => {
  afterEach(() => { marker = { color: 'yellow', style: 'highlight', opacity: 1 }; });
  it('stroke sketch rides on the new element, and no key when the marker is clean', () => {
    marker = { ...marker, stroke: 'sketch' };
    mount(); press(); move(150, 150);
    expect(dispatch.mock.calls[0][0].payload.stroke).toBe('sketch');
    window.dispatchEvent(new MouseEvent('mouseup')); dispatch.mockClear(); // the release commits the first swipe
    act(() => render(null, container!));
    marker = { color: 'yellow', style: 'highlight', opacity: 1 };
    mount(); press(); move(150, 150);
    expect('stroke' in dispatch.mock.calls[0][0].payload).toBe(false);
  });
});

describe('READ-14: the swiped mark carries pencil', () => {
  afterEach(() => { marker = { color: 'yellow', style: 'highlight', opacity: 1 }; });
  it('style pencil rides on the new element, with no stroke or width', () => {
    marker = { color: 'yellow', style: 'pencil', opacity: 0.5, stroke: 'sketch', strokeWidth: 2 };
    mount(); press(); move(150, 150);
    const payload = dispatch.mock.calls[0][0].payload;
    expect(payload.style).toBe('pencil');
    expect('stroke' in payload).toBe(false);
    expect('strokeWidth' in payload).toBe(false);
  });
});

describe('useMarkSwipe threshold', () => {
  it('a mouse drag lays a mark while armed and none once the marker is put down', () => {
    mount(); press(); move(150, 150);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'ADD_ELEMENT' }));
    window.dispatchEvent(new MouseEvent('mouseup'));
    dispatch.mockClear(); onPress.mockClear();
    armed = false; act(() => render(null, container!)); mount(); press(); move(150, 150);
    expect(dispatch).not.toHaveBeenCalled();
    expect(onPress).not.toHaveBeenCalled();
  });

  it('a press and release with no movement dispatches nothing', () => {
    mount(); press();
    window.dispatchEvent(new MouseEvent('mouseup'));
    move(150, 150);
    expect(dispatch).not.toHaveBeenCalled();
    expect(onPress).not.toHaveBeenCalled();
  });

  it('a 2 px move then release dispatches nothing', () => {
    mount(); press();
    move(102, 100);
    window.dispatchEvent(new MouseEvent('mouseup'));
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('a 6 px move adds the element once, at the press point', () => {
    mount(); press();
    move(106, 100);
    move(130, 100);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0]).toMatchObject({ type: 'ADD_ELEMENT', payload: { left: 10, top: 10 } });
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('unmount before the threshold removes the window listeners', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    mount(); press();
    const added = add.mock.calls.map((c) => c[0]);
    expect(added).toContain('mousemove');
    act(() => render(null, container!));
    for (const type of added) expect(remove.mock.calls.map((c) => c[0])).toContain(type);
    move(200, 200);
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('useMarkSwipe what a press lays', () => {
  const swipeCall = () => vi.mocked(startHighlightSwipe).mock.calls.at(-1)!;
  beforeEach(() => { vi.mocked(startHighlightSwipe).mockClear(); });
  afterEach(() => { marker = { color: 'yellow', style: 'highlight', opacity: 1 }; });

  it('lays an empty highlight at the press in the marker, and starts the swipe on it', () => {
    marker = { color: '#FF8FCF', style: 'underline', opacity: 0.5 };
    mount(); press(); move(150, 150);
    const added = dispatch.mock.calls[0][0].payload;
    expect(added).toMatchObject({ type: 'highlight', pageIndex: 0, left: 10, top: 10, width: 0, height: 0, bands: [], color: '#FF8FCF', style: 'underline', opacity: 0.5 });
    expect(swipeCall()[1]).toMatchObject({ pageIndex: 0, id: added.id });
  });

  it('the plain marker adds no style or opacity of its own', () => {
    mount(); press(); move(150, 150);
    const added = dispatch.mock.calls[0][0].payload;
    expect('style' in added).toBe(false);
    expect('opacity' in added).toBe(false);
  });

  it('a mouse press swipes as a mouse, a finger as a finger whose click is not ours to swallow', () => {
    mount(); press(); move(150, 150);
    expect(swipeCall()[0].isMouse).toBe(true);
    window.dispatchEvent(new MouseEvent('mouseup'));
    pressTouch(); move(250, 150);
    expect(swipeCall()[0].isMouse).toBe(false);
  });

  it('a secondary button never marks', () => {
    mount();
    const target = document.createElement('div');
    handler({ button: 2, pointerType: 'mouse', clientX: 100, clientY: 100, target, currentTarget: target } as unknown as PointerEvent);
    move(150, 150);
    expect(dispatch).not.toHaveBeenCalled();
    expect(onPress).not.toHaveBeenCalled();
  });

  it('keeps the marker armed: a swipe that asks to disarm dispatches nothing, anything else passes through', () => {
    mount(); press(); move(150, 150);
    dispatch.mockClear();
    const swipeDispatch = swipeCall()[0].dispatch;
    swipeDispatch({ type: 'DISARM_TOOL' } as never);
    expect(dispatch).not.toHaveBeenCalled();
    swipeDispatch({ type: 'SET_ACTIVE_ELEMENT_ID', payload: null } as never);
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_ACTIVE_ELEMENT_ID', payload: null });
  });
});

describe('useMarkSwipe touch intent', () => {
  it('a touch press moving 30 px down lays no element and leaves the scroll to the browser', () => {
    mount(); pressTouch();
    move(100, 130);
    move(130, 130);
    expect(dispatch).not.toHaveBeenCalled();
    expect(onPress).not.toHaveBeenCalled();
  });

  it('a touch press moving 30 px sideways lays an element', () => {
    mount(); pressTouch();
    move(130, 100);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0]).toMatchObject({ type: 'ADD_ELEMENT' });
  });
});

describe('useMarkSwipe two fingers', () => {
  const finger = (x: number, y: number) => ({ clientX: x, clientY: y });
  const touch = (type: string, touches: Array<{ clientX: number; clientY: number }>) =>
    window.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { touches }));

  it('a second finger while the swipe is pending lays nothing, even once the first drifts sideways', () => {
    mount(); pressTouch();
    touch('touchstart', [finger(100, 100), finger(200, 100)]);
    touch('touchmove', [finger(130, 100), finger(200, 100)]);
    expect(dispatch).not.toHaveBeenCalled();
    expect(onPress).not.toHaveBeenCalled();
  });

  it('a second finger moving while the swipe is pending lays nothing', () => {
    mount(); pressTouch();
    touch('touchmove', [finger(130, 100), finger(200, 100)]);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('a second finger after the mark began cancels it: the element goes, no history, no announcement', () => {
    mount(); pressTouch();
    move(130, 100);
    expect(dispatch.mock.calls[0][0]).toMatchObject({ type: 'ADD_ELEMENT' });
    touch('touchstart', [finger(130, 100), finger(250, 100)]);
    // the real cancel deletes the element, then clears the selection: nothing is added or deleted after the delete
    const calls = dispatch.mock.calls.map((c) => c[0]);
    expect(calls.map((c) => c.type)).toEqual(['ADD_ELEMENT', 'DELETE_ELEMENT', 'SET_ACTIVE_ELEMENT_ID']);
    expect(calls[1]).toMatchObject({ type: 'DELETE_ELEMENT', payload: calls[0].payload.id });
    expect(logAction).not.toHaveBeenCalled();
    expect(setAnnouncement).not.toHaveBeenCalled();
    expect(dispatch.mock.calls.some((c) => c[0].type === 'ADD_ACTION_HISTORY')).toBe(false);
  });
});

describe('useMarkSwipe off the text', () => {
  const finger = (x: number, y: number) => ({ clientX: x, clientY: y });
  const touch = (type: string, touches: Array<{ clientX: number; clientY: number }>) =>
    window.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { touches }));
  // The browser's zoom: only a zoomed page can move sideways under one finger, so only then is a line's move claimed.
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no visualViewport, so the zoom is a viewport that reports its scale.
  const zoom = (scale: number) => Object.defineProperty(window, 'visualViewport', { value: { scale }, configurable: true });
  beforeEach(() => zoom(2));
  afterEach(() => zoom(1));

  it('a sideways start off a line lays nothing and moves the page sideways with the finger', () => {
    offTheText();
    mount(); const workspace = pressTouch();
    touch('touchmove', [finger(130, 100)]);
    expect(dispatch).not.toHaveBeenCalled();
    expect(onPress).not.toHaveBeenCalled();
    expect(workspace.scrollLeft).toBe(20);
    touch('touchmove', [finger(90, 160)]);
    expect(workspace.scrollLeft).toBe(60);
  });

  it('stops moving the page when the finger lifts or a second finger lands', () => {
    offTheText();
    mount(); const workspace = pressTouch();
    touch('touchstart', [finger(100, 100), finger(200, 100)]);
    touch('touchmove', [finger(130, 100)]);
    expect(workspace.scrollLeft).toBe(50);
    const lifted = pressTouch();
    touch('touchend', []);
    touch('touchmove', [finger(130, 100)]);
    expect(lifted.scrollLeft).toBe(50);
  });

  it('a sideways start on a line marks as before and leaves the page', () => {
    onTheText();
    mount(); const workspace = pressTouch();
    touch('touchmove', [finger(130, 100)]);
    expect(dispatch.mock.calls[0][0]).toMatchObject({ type: 'ADD_ELEMENT' });
    expect(workspace.scrollLeft).toBe(50);
  });

  // R52 under the browser's zoom: a zoomed page pans sideways with one finger whatever touch-action says, so a press on a
  // line claims its sideways moves; a vertical one, or any move off the text, stays the browser's.
  it('on a line, a sideways move is claimed from the first pixel, a vertical one is left to the browser', () => {
    onTheText();
    mount(); pressTouch();
    expect(touch('touchmove', [finger(100, 104)])).toBe(true);
    expect(touch('touchmove', [finger(104, 101)])).toBe(false);
  });

  // WebKit reads the touch listeners in place when a touch starts: one added at the press cannot stop that touch's pan.
  it('the claiming touchmove listener is in place before any press', () => {
    const added = vi.spyOn(window, 'addEventListener');
    onTheText();
    mount();
    expect(added).toHaveBeenCalledWith('touchmove', expect.any(Function), { passive: false });
    added.mockClear();
    pressTouch();
    expect(added.mock.calls.some(([type, , options]) => type === 'touchmove' && (options as AddEventListenerOptions)?.passive === false)).toBe(false);
  });

  it('at the browser\'s 1x nothing is claimed: the page cannot move sideways, and a scroll stays the browser\'s', () => {
    zoom(1);
    onTheText();
    mount(); pressTouch();
    expect(touch('touchmove', [finger(104, 101)])).toBe(true);
    touch('touchmove', [finger(130, 100)]);
    expect(dispatch.mock.calls[0][0]).toMatchObject({ type: 'ADD_ELEMENT' });
    // the real swipe, once begun, owns the finger: it stops the page scrolling under it
    expect(touch('touchmove', [finger(160, 102)])).toBe(false);
  });

  it('zoomed in, a move is claimed only once it is as sideways as a mark: a diagonal stays a scroll', () => {
    onTheText();
    mount(); pressTouch();
    expect(touch('touchmove', [finger(103, 102)])).toBe(true);
    expect(touch('touchmove', [finger(115, 110)])).toBe(true);
  });

  it('put down, the marker listens to no touch at all', () => {
    const added = vi.spyOn(window, 'addEventListener');
    armed = false;
    mount();
    expect(added.mock.calls.some(([type]) => type === 'touchmove')).toBe(false);
  });

  it('once a line\'s swipe has begun, its later moves stay claimed until the finger lifts', () => {
    onTheText();
    mount(); pressTouch();
    touch('touchmove', [finger(130, 100)]);
    expect(dispatch.mock.calls[0][0]).toMatchObject({ type: 'ADD_ELEMENT' });
    expect(touch('touchmove', [finger(160, 102)])).toBe(false);
    expect(touch('touchmove', [finger(162, 140)])).toBe(false);
    touch('touchend', []);
    expect(touch('touchmove', [finger(200, 100)])).toBe(true);
  });

  it('two fingers are never claimed, mid-swipe or not: the pinch stays the browser\'s', () => {
    onTheText();
    mount(); pressTouch();
    touch('touchmove', [finger(130, 100)]);
    expect(touch('touchmove', [finger(140, 100), finger(260, 100)])).toBe(true);
  });

  it('off a line, nothing is claimed: the browser pans the zoomed page', () => {
    offTheText();
    mount(); pressTouch();
    expect(touch('touchmove', [finger(104, 100)])).toBe(true);
  });

  it('without a reader a sideways start marks, as before', () => {
    mount(); pressTouch();
    touch('touchmove', [finger(130, 100)]);
    expect(dispatch.mock.calls[0][0]).toMatchObject({ type: 'ADD_ELEMENT' });
  });

  it('no canvas to read (a null reader) counts as on a line', () => {
    mount(); pressTouch();
    touch('touchmove', [finger(130, 100)]);
    expect(dispatch.mock.calls[0][0]).toMatchObject({ type: 'ADD_ELEMENT' });
  });

  it('one touch press that marks reads once and the gesture gets that reader', () => {
    onTheText();
    pageGeometry = { width: 612, height: 500 };
    fallbackDirection = 'rtl';
    mount(); pressTouch();
    touch('touchmove', [finger(130, 100)]);
    expect(createSwipeReader).toHaveBeenCalledTimes(1);
    // Over the page's own canvas, at the page's own height and the direction at the press.
    expect(createSwipeReader).toHaveBeenCalledWith(pageCanvas, 500, 'rtl');
    expect(vi.mocked(startHighlightSwipe).mock.calls.at(-1)![0].reader).toBe(vi.mocked(createSwipeReader).mock.results[0].value);
  });

  it('a page still being drawn under its soft copy lays nothing', () => {
    pageCopy = pageWith(true);
    onTheText();
    mount(); pressTouch();
    expect(touch('touchmove', [finger(130, 100)])).toBe(true);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('a page that is only a soft copy lays nothing and leaves the scroll to the browser', () => {
    pageCopy = pageWith(true);
    mount(); const workspace = pressTouch();
    expect(touch('touchmove', [finger(130, 100)])).toBe(true);
    expect(dispatch).not.toHaveBeenCalled();
    expect(onPress).not.toHaveBeenCalled();
    expect(workspace.scrollLeft).toBe(50);
  });

  it('a mouse swipe on a page that is only a soft copy lays nothing', () => {
    pageCopy = pageWith(true);
    mount();
    const wrapper = document.createElement('div');
    const copy = document.createElement('div');
    copy.setAttribute('data-page-copy', '');
    copy.append(pageCopy);
    const target = document.createElement('div');
    wrapper.append(copy, target);
    handler({ button: 0, pointerType: 'mouse', clientX: 100, clientY: 100, target, currentTarget: target } as unknown as PointerEvent);
    move(150, 100);
    expect(dispatch).not.toHaveBeenCalled();
    expect(onPress).not.toHaveBeenCalled();
  });

  it('a mouse press never asks for a reader', () => {
    onTheText();
    mount(); press();
    // The swipe starts on the first move; by then a touch would have read the page, a mouse has not.
    expect(createSwipeReader).not.toHaveBeenCalled();
    move(130, 100);
    expect(vi.mocked(startHighlightSwipe).mock.calls.at(-1)![0]).not.toHaveProperty('reader');
  });

  it('a mouse ignores the line test', () => {
    offTheText();
    mount(); press();
    move(130, 100);
    expect(dispatch.mock.calls[0][0]).toMatchObject({ type: 'ADD_ELEMENT' });
  });
});

describe('useMarkSwipe on an existing highlight', () => {
  /** A press whose target is inside a highlight that sits on the page. */
  function pressOnMark(pointerType: 'touch' | 'mouse', x = 100, y = 100) {
    const page = document.createElement('div');
    const mark = document.createElement('div');
    mark.setAttribute('data-element-id', 'h1');
    const band = document.createElement('span');
    mark.append(band);
    page.append(mark);
    handler({ button: 0, pointerType, clientX: x, clientY: y, target: band, currentTarget: page } as unknown as PointerEvent);
  }

  it('R52: a finger moving sideways from a highlight lays a new band, as from any line of text', () => {
    mount(); pressOnMark('touch');
    move(130, 100);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0]).toMatchObject({ type: 'ADD_ELEMENT' });
  });

  it('a finger moving down from a highlight lays nothing and leaves the scroll to the browser', () => {
    mount(); pressOnMark('touch');
    move(100, 130);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('a mouse press on a highlight is a click that picks it and lays nothing, however far it drags', () => {
    mount(); pressOnMark('mouse');
    move(160, 100);
    expect(dispatch).not.toHaveBeenCalled();
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('the swipe preview draws the mark as it will stand', () => {
  afterEach(() => { marker = { color: 'yellow', style: 'highlight', opacity: 1 }; pageGeometry = undefined; });
  it('a sketched marker puts an svg path in the draft layer; a clean one fills divs', () => {
    pageGeometry = { width: 600, height: 800 };
    marker = { ...marker, stroke: 'sketch' };
    mount(); press(); move(150, 150);
    const { paintDraft } = vi.mocked(startHighlightSwipe).mock.calls.at(-1)![0];
    const node = document.createElement('div');
    const draft = document.createElement('div');
    draft.setAttribute('data-highlight-draft', '');
    node.append(draft);
    const g = { left: 10, top: 10, width: 50, height: 10, bands: [{ left: 0, top: 0, width: 100, height: 100 }] };
    paintDraft!(node, g);
    expect(draft.querySelector('svg[data-highlight-sketch] path')!.getAttribute('d')).toBeTruthy();
    expect(draft.querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 300 80');
    paintDraft!(node, null);
    expect(draft.children).toHaveLength(0);
  });
});

describe('READ-01: the swipe decides the direction on a page with no text', () => {
  const swipeDirectionAfter = (...moves: Array<[number, number]>) => {
    vi.mocked(startHighlightSwipe).mockClear();
    mount(); press();
    move(...moves[0]);
    const deps = vi.mocked(startHighlightSwipe).mock.calls[0][0];
    let answer;
    for (const [x, y] of moves) { move(x, y); answer = deps.directionAt!({ x: x / 10, y: y / 10 }); }
    return answer;
  };
  it('a leftward swipe reads rtl while the reader language is ltr', () => {
    expect(swipeDirectionAfter([80, 100], [30, 100], [-40, 100])).toBe('rtl');
  });
  it('a rightward swipe reads ltr while the fallback is rtl', () => {
    fallbackDirection = 'rtl';
    expect(swipeDirectionAfter([120, 100], [180, 100], [20, 100])).toBe('ltr');
  });
  it('before a clear sideways move the fallback answers', () => {
    fallbackDirection = 'rtl';
    expect(swipeDirectionAfter([104, 100], [105, 103])).toBe('rtl');
  });
  it('a text page keeps its text direction whatever the swipe does', () => {
    textDirection = 'ltr';
    fallbackDirection = 'rtl';
    expect(swipeDirectionAfter([80, 100], [30, 100], [-40, 100])).toBe('ltr');
  });
});
