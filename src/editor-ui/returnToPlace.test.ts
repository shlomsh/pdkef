// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetScreen, setScreen } from '../test/support/screen.ts';
import { holdAt, theStart, whereReading } from './returnToPlace.ts';

// Ten pages of 1000px, laid out by hand under the scroll: jsdom has no layout and no scrolling.
let scroll = 0;
let documentHeight = 0;
let pages = 0;
const LINE = 192; // a quarter of jsdom's 768px window
const done = vi.fn();
let stop = () => {};
const scrollLimit = () => Math.max(0, documentHeight - window.innerHeight);
const grow = (count: number) => { pages = count; documentHeight = count * 1000; };
const frames = (ms: number) => vi.advanceTimersByTime(ms);

/** Frames that take as long as a test says. */
function slowFrames() {
  let clock = 0;
  const waiting: FrameRequestCallback[] = [];
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a busy page is a clock that runs with few frames or none
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: frames of a chosen length exist nowhere in jsdom
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => waiting.push(run));
  return (after: number) => { clock += after; waiting.splice(0).forEach((run) => run(clock)); };
}

beforeEach(() => {
  vi.useFakeTimers();
  scroll = 0;
  done.mockClear();
  grow(0);
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout
  vi.spyOn(document, 'querySelectorAll').mockImplementation(() => Array.from({ length: pages }, (_, i) => ({ getBoundingClientRect: () => ({ top: i * 1000 - scroll, height: 1000 }) })) as never);
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot scroll
  vi.spyOn(window, 'scrollTo').mockImplementation(((to: ScrollToOptions) => { scroll = Math.min(scrollLimit(), Math.max(0, to.top!)); }) as never);
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot scroll
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scroll);
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(() => documentHeight);
});
afterEach(() => { stop(); resetScreen(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('holdAt', () => {
  it('waits for the page, goes there, and is done once it has been steady for a second', () => {
    stop = holdAt(whereReading({ page: 6, at: 0 }), done);
    frames(500);
    grow(10);
    frames(100);
    expect(scroll).toBe(6000 - LINE);
    expect(done).not.toHaveBeenCalled();
    frames(1100);
    expect(done).toHaveBeenCalledOnce();
  });

  it('comes back when the browser puts its own old scroll in as the page grows', () => {
    stop = holdAt(whereReading({ page: 6, at: 0 }), done);
    grow(8);
    frames(100);
    grow(10);
    scroll = scrollLimit();
    frames(100);
    expect(scroll).toBe(6000 - LINE);
  });

  it('puts a new file at its start again when the move there is lost, as iOS does with the first one', () => {
    grow(9);
    scroll = scrollLimit();
    stop = holdAt(theStart, done);
    expect(scroll).toBe(0);
    frames(100);
    scroll = scrollLimit();
    frames(50);
    expect(scroll).toBe(0);
    frames(1100);
    expect(done).toHaveBeenCalledOnce();
  });

  // As recorded on an iPhone: Safari applied two earlier scrolls late, at a height that no longer changed.
  it.each([['a phone', 'coarse'], ['a computer', 'fine']] as const)('comes back however often the browser moves the page by itself, on %s', (_name, pointer) => {
    setScreen({ pointer });
    grow(10);
    stop = holdAt(whereReading({ page: 6, at: 0 }), done);
    frames(100);
    for (const [at, after] of [[2000, 900], [2000, 107], [scrollLimit(), 700], [2000, 300], [scrollLimit(), 50]] as const) {
      scroll = at;
      frames(after);
      expect(scroll).toBe(6000 - LINE);
      expect(done).not.toHaveBeenCalled();
    }
    frames(1100);
    expect(done).toHaveBeenCalledOnce();
  });

  it('asks for a place on the page, never for a distance: iOS can apply it late, when the page stands elsewhere', () => {
    const byDistance = vi.spyOn(window, 'scrollBy');
    grow(10);
    stop = holdAt(whereReading({ page: 6, at: 0 }), done);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 6000 - LINE, left: 0, behavior: 'instant' });
    expect(byDistance).not.toHaveBeenCalled();
  });

  it('does not take a page that froze for one that is steady: the layout after the freeze still moves it', () => {
    const frame = slowFrames();
    grow(10);
    stop = holdAt(whereReading({ page: 6, at: 0 }), done);
    frame(16);
    frame(1700); // the book is being laid out: nothing is drawn meanwhile
    expect(done).not.toHaveBeenCalled();
    scroll = 300; // and then it is another height, and the browser has moved the page
    documentHeight = 9500;
    frame(16);
    expect(scroll).toBe(6000 - LINE);
    for (let i = 0; i < 70; i += 1) frame(16);
    expect(done).toHaveBeenCalledOnce();
  });

  it('starts its second again when the page takes another height', () => {
    grow(10);
    stop = holdAt(whereReading({ page: 2, at: 0 }), done);
    frames(900);
    grow(12);
    frames(900);
    expect(done).not.toHaveBeenCalled();
    frames(300);
    expect(done).toHaveBeenCalledOnce();
  });

  it('keeps the place through a touch made before the pages are there, and gives way to one after', () => {
    stop = holdAt(whereReading({ page: 6, at: 0 }), done);
    window.dispatchEvent(new Event('touchstart'));
    expect(done).not.toHaveBeenCalled();
    grow(10);
    frames(50);
    expect(scroll).toBe(6000 - LINE);
    window.dispatchEvent(new Event('touchmove')); // the finger that is still down
    expect(done).toHaveBeenCalledOnce();
  });

  it('gives way to a reader who drags the scroll bar, which sends no event of its own', () => {
    grow(10);
    stop = holdAt(whereReading({ page: 6, at: 0 }), done);
    frames(100);
    for (let i = 0; i < 6; i += 1) { scroll -= 300; frames(17); }
    expect(done).toHaveBeenCalledOnce();
    const left = scroll;
    frames(500);
    expect(scroll).toBe(left);
  });

  it('gives way to that drag while the pages are still being drawn and every frame is slow', () => {
    const frame = slowFrames();
    grow(10);
    stop = holdAt(whereReading({ page: 6, at: 0 }), done);
    frame(16);
    for (let i = 0; i < 4; i += 1) { scroll -= 300; frame(90); }
    expect(done).toHaveBeenCalledOnce();
  });

  it('gives way to that drag on a tablet with a mouse', () => {
    setScreen({ pointer: 'coarse', anyPointer: 'fine' });
    grow(10);
    stop = holdAt(whereReading({ page: 6, at: 0 }), done);
    frames(100);
    for (let i = 0; i < 6; i += 1) { scroll -= 300; frames(17); }
    expect(done).toHaveBeenCalledOnce();
  });

  it('takes no number of moves for a reader on a phone, however close together: a finger sends its own events', () => {
    setScreen({ pointer: 'coarse' });
    grow(10);
    stop = holdAt(whereReading({ page: 6, at: 0 }), done);
    frames(100);
    for (let i = 0; i < 6; i += 1) { scroll = 2000; frames(17); }
    expect(done).not.toHaveBeenCalled();
    expect(scroll).toBe(6000 - LINE);
  });

  it.each([['above the start', { page: 0, at: -3 }, 0], ['past the end', { page: 9, at: 4 }, 10_000 - 768]])('is steady at the nearest place it can reach, %s', (_name, place, at) => {
    grow(10);
    stop = holdAt(whereReading(place), done);
    frames(1200);
    expect(scroll).toBe(at);
    expect(done).toHaveBeenCalledOnce();
  });

  it.each(['wheel', 'touchstart', 'keydown'])('stops at once on a %s', (type) => {
    grow(10);
    stop = holdAt(whereReading({ page: 6, at: 0 }), done);
    window.dispatchEvent(new Event(type));
    expect(done).toHaveBeenCalledOnce();
  });
});
