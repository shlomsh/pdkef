import { render } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { answerNetwork } from '../test/support/network.ts';
import { setScreen } from '../test/support/screen.ts';
import PinnedNotes from './PinnedNotes.tsx';
import { notesOnBoards, notesToShow, type PinnedNote } from './pinnedNote';

const note = (tool: string, comment = 'Worked well', stars = 5): PinnedNote =>
  ({ tool, stars, comment, place: 'Nakuru, Kenya' }) as PinnedNote;
const props = { byLine: '{tool} {place}', more: 'Read more', less: 'Show less', previous: 'Previous notes', next: 'Next notes' };

let container: HTMLElement | null = null;
afterEach(() => {
  if (container) act(() => render(null, container!));
  container?.remove();
  container = null;
  fetchSpy?.mockRestore();
});

answerNetwork();

let fetchSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  fetchSpy = vi.spyOn(globalThis, 'fetch');
});
function mount(notes: unknown[], extra: Record<string, unknown> = {}) {
  container = document.createElement('div');
  document.body.appendChild(container);
  act(() => render(<PinnedNotes {...props} notes={notes as PinnedNote[]} {...extra} />, container!));
}

describe('PinnedNotes', () => {
  it('renders nothing for an empty list, and never fetches', () => {
    mount([]);
    expect(container!.innerHTML).toBe('');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('renders the comment and by-line from its props', () => {
    mount([note('redact', 'Very clear')]);
    expect(container!.textContent).toContain('Very clear');
    expect(container!.textContent).toContain('Blur & Redact Nakuru, Kenya');
    expect(container!.querySelectorAll('li')).toHaveLength(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('shows a vote with no words as stars, tool and the country named in English on every page', () => {
    const vote = { tool: 'merge', stars: 4, country: 'KE' };
    mount([{ ...vote, region: 'Nakuru' }]);
    expect(container!.textContent).toContain('Merge PDF Nakuru, Kenya');
    act(() => render(null, container!));
    mount([vote]);
    expect(container!.textContent).toContain('Merge PDF Kenya');
    expect(container!.querySelector('svg')!.getAttribute('aria-label')).toBe('4 / 5');
    act(() => render(null, container!));
    mount([vote], { locale: 'he', byLine: '{tool}, מישהו ב{place}' });
    // Same format as an approved note's hand-written place, whatever the page language.
    expect(container!.textContent).toContain('Kenya');
    expect(container!.textContent).not.toContain('קניה');
  });

  it('puts the country flag beside the place, and none without a country', () => {
    mount([{ tool: 'merge', stars: 5, country: 'KE' }], { flags: ['KE'], spriteUrl: '/flags/notes-0123456789.svg' });
    const flag = container!.querySelector('img')!;
    expect(flag.getAttribute('src')).toBe('/flags/notes-0123456789.svg#KE');
    expect(flag.getAttribute('width')).toBe('36');
    expect(flag.getAttribute('height')).toBe('24');
    expect(flag.getAttribute('loading')).toBe('lazy');
    expect(flag.getAttribute('alt')).toBe('');
    expect(flag.parentElement!.textContent).toBe('Kenya');
    act(() => render(null, container!));
    mount([note('merge')]);
    expect(container!.querySelector('img')).toBeNull();
  });

  it('draws no flag for a country the sprite does not carry, and still names the place', () => {
    mount([{ tool: 'merge', stars: 5, country: 'KE' }, { tool: 'merge', stars: 5, country: 'XX' }], { flags: ['KE'], spriteUrl: '/flags/notes-0123456789.svg' });
    const [first, second] = [...container!.querySelectorAll('li')];
    expect(first!.querySelector('img')).not.toBeNull();
    expect(second!.querySelector('img')).toBeNull();
    act(() => render(null, container!));
    mount([{ tool: 'merge', stars: 5, country: 'KE' }]);
    expect(container!.querySelector('img')).toBeNull();
    expect(container!.textContent).toContain('Kenya');
    act(() => render(null, container!));
    mount([{ tool: 'merge', stars: 5, country: 'KE' }], { flags: ['KE'] });
    expect(container!.querySelector('img')).toBeNull();
  });

  it('dates a note in the page language, and leaves out a date it does not have', () => {
    mount([{ tool: 'merge', stars: 5, country: 'KE', day: '2026-11-11' }]);
    const time = container!.querySelector('time')!;
    expect(time.getAttribute('datetime')).toBe('2026-11-11');
    expect(time.textContent).toBe('Nov 11, 2026');
    act(() => render(null, container!));
    mount([note('merge')]);
    expect(container!.querySelector('time')).toBeNull();
  });

  it('opens any note on a click, long, short or wordless, one at a time', () => {
    mount([note('redact', 'a long story '.repeat(30)), note('merge', 'Short'), { tool: 'split', stars: 5, country: 'KE' }]);
    const buttons = [...container!.querySelectorAll('li')].map((li) => li.querySelector('button')!);
    expect(buttons.filter(Boolean)).toHaveLength(3);
    const open = () => buttons.map((b) => b.getAttribute('aria-expanded'));
    expect(buttons[1]!.getAttribute('aria-label')).toBe('Read more');
    act(() => buttons[1]!.click());
    expect(open()).toEqual(['false', 'true', 'false']);
    expect(buttons[1]!.getAttribute('aria-label')).toBe('Show less');
    act(() => buttons[2]!.click());
    expect(open()).toEqual(['false', 'false', 'true']);
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(open()).toEqual(['false', 'false', 'false']);
  });

  it('opens a long story two columns wide, so it is never taller than the strip', () => {
    mount([note('redact', 'a long story '.repeat(30)), note('merge', 'Short')]);
    const [long, short] = [...container!.querySelectorAll('li')];
    const wide = () => [long, short].map((li) => li!.className.includes('long'));
    expect(wide()).toEqual([false, false]);
    act(() => long!.querySelector('button')!.click());
    expect(wide()).toEqual([true, false]);
    act(() => short!.querySelector('button')!.click());
    expect(wide()).toEqual([false, false]);
  });

  it('reads a comment in the direction of most of its letters, and leaves one with no letters to the page', () => {
    const dirs = ['Works great.', 'PDF מעולה, תודה!', 'I typed שלום and it worked.', '👌 10/10'];
    mount(dirs.map((comment) => note('redact', comment)));
    expect([...container!.querySelectorAll('li p:first-child')].map((p) => p.getAttribute('dir'))).toEqual(['ltr', 'rtl', 'ltr', null]);
  });

  it('shows markup in a comment as text', () => {
    mount([note('redact', 'so <b>good</b>')]);
    expect(container!.querySelector('li b')).toBeNull();
    expect(container!.textContent).toContain('so <b>good</b>');
  });
});

describe('PinnedNotes: going through the notes', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => note('redact', `n${i}`));
  const button = (label: string) => container!.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  /** jsdom has no layout: the strip's sizes are given. */
  const size = (list: HTMLElement, scrollLeft: number) => {
    Object.defineProperties(list, {
      clientWidth: { configurable: true, value: 700 },
      scrollWidth: { configurable: true, value: 2100 },
      scrollLeft: { configurable: true, value: scrollLeft },
    });
    act(() => { list.dispatchEvent(new Event('scroll')); });
  };

  /** A strip that records where each scroll heads and stays put until `at` moves it, as one still moving does. */
  const strip = (list: HTMLElement, sign = 1) => {
    let left = 0;
    list.style.padding = '0';
    list.style.columnGap = '20px';
    Object.defineProperties(list, {
      clientWidth: { configurable: true, value: 700 },
      scrollWidth: { configurable: true, value: 2100 },
      scrollLeft: { configurable: true, get: () => left },
    });
    Object.defineProperty(list.children[0]!, 'offsetWidth', { configurable: true, value: 214 });
    const scrollTo = vi.fn();
    list.scrollTo = scrollTo;
    const at = (gone: number) => { left = sign * gone; act(() => { list.dispatchEvent(new Event('scroll')); }); };
    at(0);
    const goals = () => scrollTo.mock.calls.map(([to]) => (to as ScrollToOptions).left);
    return { goals, at };
  };

  it('has no arrows when nine notes or fewer are all there is', () => {
    mount(many(9));
    expect(button('Next notes')).toBeNull();
    expect(button('Previous notes')).toBeNull();
  });

  it('keeps one list of every note, and starts with only the next arrow live', () => {
    mount(many(27));
    expect(container!.querySelectorAll('ul')).toHaveLength(1);
    expect(container!.querySelectorAll('li')).toHaveLength(27);
    expect(off('Previous notes')).toBe(true);
    expect(off('Next notes')).toBe(false);
  });

  const off = (label: string) => button(label)!.getAttribute('aria-disabled') === 'true';

  it('disables the arrow that has nowhere to go, left to right and right to left', () => {
    mount(many(27));
    const list = container!.querySelector('ul')!;
    for (const sign of [1, -1]) {
      size(list, sign * 700);
      expect([off('Previous notes'), off('Next notes')]).toEqual([false, false]);
      size(list, sign * 1400);
      expect([off('Previous notes'), off('Next notes')]).toEqual([false, true]);
      size(list, 0);
      expect([off('Previous notes'), off('Next notes')]).toEqual([true, false]);
    }
  });

  it('keeps an arrow at its end focusable, and a press on it does nothing', () => {
    mount(many(27));
    const list = container!.querySelector('ul')!;
    list.scrollTo = vi.fn();
    size(list, 0);
    // A disabled button drops the focus to the body.
    expect(button('Previous notes')!.disabled).toBe(false);
    expect(off('Previous notes')).toBe(true);
    act(() => button('Previous notes')!.click());
    expect(list.scrollTo).not.toHaveBeenCalled();
  });

  it('brings a peeking note in by its column before it opens, read from layout and not from its tilt', () => {
    mount(many(27));
    const list = container!.querySelector('ul')!;
    list.style.columnGap = '20px';
    list.style.padding = '0';
    list.scrollTo = vi.fn();
    Object.defineProperties(list, { scrollWidth: { value: 2100 }, clientWidth: { value: 680 }, offsetLeft: { value: 40 }, scrollLeft: { value: 0 } });
    const [first, peeking] = [list.children[0] as HTMLElement, list.children[9] as HTMLElement];
    Object.defineProperties(first, { offsetLeft: { value: 40 }, offsetWidth: { value: 200 } });
    Object.defineProperties(peeking, { offsetLeft: { value: 700 }, offsetWidth: { value: 200 } });
    // A paper mid-drop is drawn past its column; that must not read as out of view.
    first.getBoundingClientRect = () => ({ left: -30, right: 190, width: 220 }) as DOMRect;
    act(() => first.querySelector('button')!.click());
    expect(list.scrollTo).not.toHaveBeenCalled();
    expect(first.getAttribute('data-side')).toBe('left');
    act(() => peeking.querySelector('button')!.click());
    expect(list.scrollTo).toHaveBeenCalledWith({ left: 220 });
    expect(peeking.getAttribute('data-side')).toBe('right');
    expect(first.hasAttribute('data-side')).toBe(false);
  });

  it('brings a note the keyboard reaches into view, once, and leaves a press to the press', () => {
    mount(many(27));
    const list = container!.querySelector('ul')!;
    const { goals } = strip(list);
    const peeking = list.children[9] as HTMLElement;
    Object.defineProperties(peeking, { offsetLeft: { value: 700 }, offsetWidth: { value: 214 } });
    const cover = peeking.querySelector('button')!;
    // A mouse or finger press focuses without `:focus-visible` (jsdom always says it has it).
    const matches = cover.matches.bind(cover);
    cover.matches = ((s: string) => s !== ':focus-visible' && matches(s)) as typeof cover.matches;
    act(() => { cover.focus(); });
    expect(goals()).toEqual([]);
    cover.matches = matches;
    act(() => { cover.blur(); cover.focus(); });
    expect(goals()).toEqual([234]);
    // Enter straight after, while it is still on its way: no second scroll.
    act(() => cover.click());
    expect(goals()).toEqual([234]);
    expect(peeking.getAttribute('data-side')).toBe('right');
  });

  it('moves by columns measured on a closed note, not on a long one open two columns wide', () => {
    mount(Array.from({ length: 27 }, (_, i) => note('redact', i ? `n${i}` : 'a long story '.repeat(30))));
    const list = container!.querySelector('ul')!;
    const { goals } = strip(list);
    Object.defineProperty(list.children[0]!, 'offsetWidth', { configurable: true, value: 448 });
    Object.defineProperty(list.children[1]!, 'offsetWidth', { value: 214 });
    // A keyboard opens it and presses Next: no pointer press outside, so the note stays open.
    act(() => list.querySelector('button')!.click());
    act(() => button('Next notes')!.click());
    expect(goals()).toEqual([702]);
  });

  it('moves by the width in view, toward the end of the line in either direction', () => {
    for (const [dir, sign] of [['ltr', 1], ['rtl', -1]] as const) {
      mount(many(27));
      const list = container!.querySelector('ul')!;
      list.style.direction = dir;
      const { goals, at } = strip(list, sign);
      at(700);
      act(() => button('Next notes')!.click());
      at(1400);
      act(() => button('Previous notes')!.click());
      // Three 234px columns fit the 700 in view: from 700 on six columns, held at the end, and three back.
      expect(goals()).toEqual([sign * 1400, sign * 702]);
      act(() => render(null, container!));
      container!.remove();
    }
  });

  it('steps a second press from where the first is heading, while the strip is still moving', () => {
    for (const [dir, sign] of [['ltr', 1], ['rtl', -1]] as const) {
      mount(many(27));
      const list = container!.querySelector('ul')!;
      list.style.direction = dir;
      const { goals, at } = strip(list, sign);
      act(() => button('Next notes')!.click());
      at(40);
      act(() => button('Next notes')!.click());
      expect(goals()).toEqual([sign * 702, sign * 1400]);
      act(() => render(null, container!));
      container!.remove();
    }
  });

  it('forgets where it was heading once it arrives, or the person moves the strip themselves', () => {
    const moves: [string, (list: HTMLElement, at: (gone: number) => void) => void][] = [
      // Scroll snapping rests on a tilted paper's box, some pixels off the column.
      ['arrival', (_, at) => at(693)],
      ['wheel', (list) => list.dispatchEvent(new Event('wheel'))],
      ['touch', (list) => list.dispatchEvent(new Event('touchstart'))],
      ['focus', (list) => list.querySelector('button')!.dispatchEvent(new FocusEvent('focus'))],
    ];
    for (const [name, moved] of moves) {
      mount(many(27));
      const list = container!.querySelector('ul')!;
      const { goals, at } = strip(list);
      act(() => button('Next notes')!.click());
      act(() => moved(list, at));
      at(234);
      act(() => button('Next notes')!.click());
      expect([name, goals().at(-1)]).toEqual([name, 936]);
      act(() => render(null, container!));
      container!.remove();
    }
  });
});

describe('PinnedNotes: a column slides in while someone looks (PDK-223)', () => {
  const REST = 4000;
  let sight: Element | null = null;
  beforeEach(() => {
    vi.useFakeTimers();
    setScreen({ reducedMotion: false });
    // jsdom has no layout, so no element at a point either.
    document.elementFromPoint = () => sight;
  });
  afterEach(() => {
    vi.useRealTimers();
    sight = null;
    delete (document as Partial<Document>).elementFromPoint;
  });

  /** A board of 27 with its strip in sight; `rest` passes that many rests, the strip arriving where it was sent. */
  const watched = (sign = 1) => {
    mount(Array.from({ length: 27 }, (_, i) => note('redact', `n${i}`)));
    const list = container!.querySelector('ul')!;
    let left = 0;
    const goals: number[] = [];
    list.style.padding = '0';
    list.style.columnGap = '20px';
    list.style.direction = sign < 0 ? 'rtl' : 'ltr';
    Object.defineProperties(list, { clientWidth: { value: 700 }, scrollWidth: { value: 1400 }, scrollLeft: { get: () => left } });
    Object.defineProperty(list.children[0]!, 'offsetWidth', { value: 214 });
    Object.defineProperty(list.children[1]!, 'offsetWidth', { value: 214 });
    list.scrollTo = ((to: ScrollToOptions) => { goals.push(to.left!); left = to.left!; }) as typeof list.scrollTo;
    sight = list;
    const scrolled = (to: number) => { left = to; act(() => { list.dispatchEvent(new Event('scroll')); }); };
    const rest = (times: number) => {
      for (let i = 0; i < times; i++) {
        act(() => { vi.advanceTimersByTime(REST); });
        act(() => { list.dispatchEvent(new Event('scroll')); });
      }
    };
    return { list, goals, rest, scrolled };
  };

  it('slides on one column at a time, in either direction, and ends at the last', () => {
    for (const sign of [1, -1]) {
      const { goals, rest } = watched(sign);
      rest(10);
      expect(goals).toEqual([sign * 234, sign * 468, sign * 700]);
      act(() => render(null, container!));
      container!.remove();
    }
  });

  it('waits until the board has been in sight for a whole rest, and while something covers it', () => {
    const { list, goals, rest } = watched();
    sight = document.body;
    rest(5);
    expect(goals).toEqual([]);
    sight = list.children[4]!;
    rest(1);
    expect(goals).toEqual([]);
    rest(1);
    expect(goals).toEqual([234]);
  });

  it('waits while a pointer moves over the notes, a keyboard is on the board, or a note is open', () => {
    const { list, goals, rest } = watched();
    rest(1);
    for (let i = 0; i < 4; i++) {
      list.dispatchEvent(new Event('pointermove', { bubbles: true }));
      rest(1);
    }
    expect(goals).toEqual([]);
    const next = container!.querySelector<HTMLButtonElement>('button[aria-label="Next notes"]')!;
    act(() => next.focus());
    rest(3);
    expect(goals).toEqual([]);
    act(() => next.blur());
    act(() => list.querySelector('button')!.click());
    rest(3);
    expect(goals).toEqual([]);
    act(() => list.querySelector('button')!.click());
    rest(2);
    expect(goals).toEqual([234]);
  });

  const swipe = (on: Element, by: [number, number]) => {
    const at = (type: string, x: number, y: number) =>
      on.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { changedTouches: [{ clientX: x, clientY: y }] }));
    at('touchstart', 200, 300);
    at('touchmove', 200 + by[0], 300 + by[1]);
    at('touchend', 200, 300);
  };
  const wheel = (on: Element, deltaX: number, deltaY: number, shiftKey = false) => on.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaX, deltaY, shiftKey }));
  // A trackpad sends a gentle swipe as many small steps.
  const steps = (on: Element, deltaX: number, deltaY: number) => { for (let i = 0; i < 8; i++) wheel(on, deltaX, deltaY); };

  it('ends for good once the person moves the notes, even out and back or while a column is on its way', () => {
    const press = () => act(() => container!.querySelector<HTMLButtonElement>('button[aria-label="Next notes"]')!.click());
    const theirs: ((list: Element) => void)[] = [
      press,
      (list) => swipe(list.children[2]!, [-60, 12]),
      (list) => wheel(list.children[2]!, 40, 6),
      (list) => steps(list.children[2]!, 3, 1),
      (list) => wheel(list.children[2]!, 0, 100, true),
    ];
    for (const move of theirs) {
      const { list, goals, rest } = watched();
      // The second look sends the strip on; no scroll event has said that it arrived.
      act(() => { vi.advanceTimersByTime(2 * REST); });
      expect(goals).toEqual([234]);
      move(list);
      const after = [...goals];
      rest(5);
      expect(goals).toEqual(after);
      act(() => render(null, container!));
      container!.remove();
    }
  });

  it('goes on when the page is scrolled past with a finger or a wheel on the notes', () => {
    const { list, goals, rest } = watched();
    swipe(list.children[2]!, [9, -140]);
    steps(list.children[2]!, 2, 12);
    steps(list.children[2]!, -2, -12);
    rest(2);
    expect(goals).toEqual([234]);
  });

  it('waits under a finger, however still, and for a rest after it lifts', () => {
    const { list, goals, rest } = watched();
    rest(1);
    list.children[2]!.dispatchEvent(Object.assign(new Event('touchstart', { bubbles: true }), { changedTouches: [{ clientX: 1, clientY: 1 }] }));
    rest(4);
    expect(goals).toEqual([]);
    list.children[2]!.dispatchEvent(Object.assign(new Event('touchend', { bubbles: true }), { changedTouches: [{ clientX: 1, clientY: 1 }] }));
    rest(1);
    expect(goals).toEqual([]);
    rest(1);
    expect(goals).toEqual([234]);
  });

  it('is not held back by the notes sliding under a pointer that lies still', () => {
    const { list, goals, rest } = watched();
    rest(1);
    // Safari sends this on its own after each slide.
    list.dispatchEvent(Object.assign(new Event('pointermove', { bubbles: true }), { movementX: 0, movementY: 0 }));
    rest(1);
    expect(goals).toEqual([234]);
  });

  it('goes on from where a new window size leaves the strip', () => {
    const { goals, rest, scrolled } = watched();
    rest(2);
    act(() => { window.dispatchEvent(new Event('resize')); });
    scrolled(190);
    rest(1);
    expect(goals).toEqual([234, 468]);
  });

  it('never moves for someone who asked for less motion', () => {
    setScreen({ reducedMotion: true });
    const { goals, rest } = watched();
    rest(5);
    expect(goals).toEqual([]);
  });
});

describe('notesToShow', () => {
  const all = [note('sign', 'a'), note('redact', 'b'), note('sign', 'c'), note('redact', 'd'), note('redact', 'e')];
  const said = (notes: readonly PinnedNote[]) => notes.map((n) => n.comment).sort();
  it('shows every tool\'s notes on a tool page while the filter is off', () => {
    expect(said(notesToShow(all, 'sign' as never))).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
  it('filters by tool when the filter is on', () => {
    expect(said(notesToShow(all, 'sign' as never, true))).toEqual(['a', 'c']);
  });
  it('is mixed, and at most 45: five screens of three by three', () => {
    const votes = Array.from({ length: 60 }, (_, i) => ({ tool: 'redact', stars: 5, country: `A${String.fromCharCode(65 + (i % 26))}` }) as PinnedNote);
    const shown = notesToShow([...votes, note('merge', 'Lovely')]);
    expect(shown).toHaveLength(45);
    expect(shown[0]!.comment).toBe('Lovely');
    expect(notesToShow(votes, 'redact' as never, true)).toHaveLength(45);
  });
});

describe('notesOnBoards', () => {
  const many = Array.from({ length: 60 }, (_, i) => note(i < 55 ? 'redact' : 'merge', `n${i}`));
  it('is the notes some board shows, so the flag file carries no flag nobody sees', () => {
    expect(new Set(notesOnBoards(many))).toEqual(new Set(notesToShow(many)));
    expect(notesOnBoards(many)).toHaveLength(45);
  });
  it('is every tool\'s board together when boards are filtered', () => {
    expect(notesOnBoards(many, true)).toHaveLength(45 + 5);
  });
});
