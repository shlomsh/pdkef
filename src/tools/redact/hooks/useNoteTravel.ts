import { useLayoutEffect, useRef } from 'preact/hooks';
import { getStickyToolShellRect, visibleViewportOrigin } from '#editor-ui/hooks/visualViewportClamp.ts';
import useVisualViewportScale, { currentScale } from '#editor-ui/hooks/useVisualViewportScale.ts';
import { eased, restTop, travelMs, underBar } from '../lib/noteTravel.ts';
import type { PlacesNoteState } from './usePlaces.ts';

/** Between the words and the note under them. */
const GAP = 12;
/** The same over the docked note, clear of a selected box's handles, which on touch stand outside it (PDK-188). */
const DOCKED_GAP = 28;
/** Kept free over the words. */
const ABOVE = 16;
const EDGE = 16;

type Anchor = PlacesNoteState['anchor'];

/** In full screen the workspace scrolls, otherwise the page does. */
function scrollerOf(page: HTMLElement): Element {
  const workspace = page.closest('[data-workspace]');
  const scrolls = workspace && workspace.scrollHeight > workspace.clientHeight && getComputedStyle(workspace).overflowY === 'auto';
  return scrolls ? workspace : document.scrollingElement ?? document.documentElement;
}

/** Where the words are on the screen. */
function wordsAt(page: HTMLElement, { left, top, height }: Anchor) {
  const sheet = page.getBoundingClientRect();
  const start = sheet.top + (sheet.height * top) / 100;
  return { left: sheet.left + (sheet.width * left) / 100, top: start, bottom: start + (sheet.height * height) / 100 };
}

const roomTop = () => (getStickyToolShellRect()?.bottom ?? 0) + ABOVE;

/** Hangs the note under its words, or over them where the window ends first. Positions are the page column's, so scrolling needs no update. */
function hang(el: HTMLElement, page: HTMLElement, anchor: Anchor, mayFlip: boolean) {
  const words = wordsAt(page, anchor);
  const frame = (el.offsetParent ?? page).getBoundingClientRect();
  const view = window.visualViewport;
  const scale = currentScale();
  const seenLeft = view ? visibleViewportOrigin(view).left : 0;
  const seenRight = seenLeft + (view?.width ?? window.innerWidth);
  const width = el.offsetWidth / scale;
  const height = el.offsetHeight / scale;
  const [first, last] = [Math.max(frame.left, seenLeft + 8 / scale), Math.min(frame.right, seenRight - 8 / scale)];
  // It starts where the words do; on a page's right side it moves in just enough to fit.
  const x = Math.max(first, Math.min(words.left, last - width));
  const under = words.bottom + GAP / scale;
  const over = words.top - GAP / scale - height;
  const flips = mayFlip && under + height > window.innerHeight - EDGE && over > (getStickyToolShellRect()?.bottom ?? 0);
  el.style.left = `${x - frame.left}px`;
  el.style.top = `${(flips ? over : under) - frame.top}px`;
}

/** Pinch-zoomed, the browser's own reveal is the one that knows both viewports (MOBI-25, Sign's useFieldNavigation). */
function revealZoomed(page: HTMLElement, { left, top, width, height }: Anchor) {
  const spot = document.createElement('span');
  Object.assign(spot.style, { position: 'absolute', left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` });
  page.append(spot);
  spot.scrollIntoView({ block: 'center', inline: 'center' });
  spot.remove();
}

/** Scrolls by `distance`, slow at both ends, telling `onStep` how far along it is. Returns a stop. */
function glide(scroller: Element, distance: number, onStep: (at: number) => void, onStop: () => void): () => void {
  const start = scroller.scrollTop;
  const end = start + distance;
  const scrollTo = (top: number) => scroller.scrollTo({ top, behavior: 'instant' });
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    scrollTo(end);
    return () => {};
  }
  let frame = 0;
  let began: number | null = null;
  const stop = () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('wheel', land);
    window.removeEventListener('touchstart', land);
    onStop();
  };
  const land = () => { scrollTo(end); stop(); };
  const step = (now: number) => {
    began ??= now;
    const at = eased(Math.min(1, (now - began) / travelMs(distance)));
    scrollTo(start + distance * at);
    onStep(at);
    if (at < 1) frame = requestAnimationFrame(step);
    else stop();
  };
  onStep(0);
  frame = requestAnimationFrame(step);
  // A scroll or a touch on the way (a trackpad still gliding, say) lands it at once: stopped halfway, the words would be off the screen.
  window.addEventListener('wheel', land, { passive: true });
  window.addEventListener('touchstart', land, { passive: true });
  return stop;
}

/** What `scroller` can really move of `distance`: a document ends. */
const within = (scroller: Element, distance: number) => (
  Math.max(-scroller.scrollTop, Math.min(distance, scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop))
);

/** The hung note stays where it was on the screen: the document moves under it. */
function travelUnder(el: HTMLElement, page: HTMLElement, before: Pick<DOMRect, 'top' | 'left'>, anchor: Anchor): () => void {
  const scroller = scrollerOf(page);
  const hung = el.getBoundingClientRect();
  const words = wordsAt(page, anchor);
  const rest = restTop(before.top, {
    top: roomTop(), bottom: window.innerHeight - EDGE, noteHeight: hung.height, placeHeight: words.bottom - words.top + GAP,
  });
  const distance = within(scroller, hung.top - rest);
  if (Math.abs(distance) < 1) return () => {};
  const { left, top } = el.style;
  const landing = hung.top - distance;
  // Fixed while it travels: a note moved against the scroll, frame by frame, trembles.
  return glide(scroller, distance, (at) => Object.assign(el.style, {
    position: 'fixed', left: `${before.left + (hung.left - before.left) * at}px`, top: `${before.top + (landing - before.top) * at}px`,
  }), () => Object.assign(el.style, { position: '', left, top }));
}

/** The docked note never moves; the next words come to where the last ones were, clear of the toolbar and of the note. */
function bringWords(el: HTMLElement, page: HTMLElement, lastBottom: number | null, anchor: Anchor): () => void {
  const words = wordsAt(page, anchor);
  const rest = restTop(lastBottom ?? words.bottom, {
    top: roomTop(), bottom: el.getBoundingClientRect().top - DOCKED_GAP, noteHeight: 0, placeHeight: words.bottom - words.top,
  });
  const scroller = scrollerOf(page);
  const distance = within(scroller, words.bottom - rest);
  return Math.abs(distance) < 1 ? () => {} : glide(scroller, distance, () => {}, () => {});
}

/** Where a called-up hung note sets off from: where it was if that was on the screen, else mid-window. */
function departure(el: HTMLElement, was: DOMRect | null): Pick<DOMRect, 'top' | 'left'> {
  const seen = was && was.top >= (getStickyToolShellRect()?.bottom ?? 0) && was.top <= window.innerHeight;
  return seen ? was : { top: window.innerHeight / 2, left: el.getBoundingClientRect().left };
}

/** Where a called-up docked note brings the words: they stay if already in view, else to mid-window. */
function landingBottom(el: HTMLElement, page: HTMLElement, anchor: Anchor): number {
  const words = wordsAt(page, anchor);
  const seen = words.top >= (getStickyToolShellRect()?.bottom ?? 0) && words.bottom <= el.getBoundingClientRect().top;
  return seen ? words.bottom : window.innerHeight / 2;
}

/**
 * PDK-227: with a mouse the note hangs under its words, and when it goes to another place the document moves rather than
 * the note, so the buttons stay by the pointer. On touch it is docked to the bottom of the screen (PlacesNote.module.css)
 * and only the document moves. Written straight to the DOM, like every other moving thing in the editor.
 */
export default function useNoteTravel(note: PlacesNoteState, getPageWrapper: (pageIndex: number) => HTMLElement | null, dock: HTMLElement | null) {
  const ref = useRef<HTMLDivElement | null>(null);
  const docked = dock !== null;
  const last = useRef<{ stop: string; anchor: Anchor; summons?: object } | null>(null);
  const travelled = useRef(false);
  const stopMoving = useRef(() => {});
  const { anchor, stop, text, arrives, summons } = note;

  const rehang = useRef(() => {});
  rehang.current = () => {
    const page = getPageWrapper(anchor.pageIndex);
    if (docked || !ref.current || !page || ref.current.style.position === 'fixed') return;
    // With a box's controls in it, it was the box that was clicked: no pointer is over the note to stay under.
    hang(ref.current, page, anchor, !travelled.current || ref.current.querySelector('[data-redact-box-bar]') !== null);
  };
  /** The bar has come, or grown a row for a Whiteout's colours. */
  const clearBar = useRef(() => {});
  clearBar.current = () => {
    const el = ref.current;
    const page = getPageWrapper(anchor.pageIndex);
    if (!el || !page || currentScale() > 1.01) return;
    if (!underBar(wordsAt(page, anchor), el.getBoundingClientRect().top - DOCKED_GAP, window.innerHeight)) return;
    stopMoving.current();
    stopMoving.current = bringWords(el, page, null, anchor);
  };

  useLayoutEffect(() => {
    const el = ref.current;
    const page = getPageWrapper(anchor.pageIndex);
    if (!el || !page) return;
    const before = el.getBoundingClientRect();
    const from = last.current;
    const lastPage = from && getPageWrapper(from.anchor.pageIndex);
    const lastBottom = from && lastPage ? wordsAt(lastPage, from.anchor).bottom : null;
    // Still on the way when its words change (Cover pressed early): it carries on from where it is.
    const calledUp = summons !== undefined && summons !== from?.summons;
    const goes = calledUp || el.style.position === 'fixed' || from?.stop !== stop;
    last.current = { stop, anchor, summons };
    if (goes) stopMoving.current();
    const first = from === null;
    travelled.current = !arrives && (travelled.current || calledUp || (goes && !first));
    rehang.current();
    if (!goes || (first && !calledUp)) return;
    if (arrives) {
      if (docked) clearBar.current();
      return;
    }
    if (currentScale() > 1.01) revealZoomed(page, anchor);
    else if (docked) stopMoving.current = bringWords(el, page, calledUp ? landingBottom(el, page, anchor) : lastBottom, anchor);
    else stopMoving.current = travelUnder(el, page, calledUp ? departure(el, from && before) : before, anchor);
  }, [docked, stop, summons, text, anchor.pageIndex, anchor.left, anchor.top, anchor.width, anchor.height]);

  useLayoutEffect(() => {
    const resized = new ResizeObserver(() => (docked ? clearBar : rehang).current());
    const page = docked ? null : ref.current?.offsetParent;
    for (const watched of [ref.current, page]) if (watched) resized.observe(watched);
    return () => { resized.disconnect(); stopMoving.current(); };
    // In and out of full screen the dock is another element, and the bar in it a new one.
  }, [dock]);
  useVisualViewportScale(() => rehang.current());

  return ref;
}
