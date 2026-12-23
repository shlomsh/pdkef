import { useLayoutEffect, useRef } from 'preact/hooks';
import { getStickyToolShellRect, visibleViewportOrigin } from '#editor-ui/hooks/visualViewportClamp.ts';
import useVisualViewportScale from '#editor-ui/hooks/useVisualViewportScale.ts';
import { eased, restTop, travelMs } from '../lib/noteTravel.ts';
import type { PlacesNoteState } from './usePlaces.ts';

/** Between the words and the note. */
const GAP = 12;
/** Kept free at the window's edges: over the words for the selected box's own controls (a mouse), under the note for the phone's bar with them. */
const ROOM = { fine: { above: 84, below: 16 }, coarse: { above: 16, below: 92 } };

const roomFor = () => (window.matchMedia('(pointer: coarse)').matches ? ROOM.coarse : ROOM.fine);

/** In full screen the workspace scrolls, otherwise the page does. */
function scrollerOf(el: HTMLElement): Element {
  const workspace = el.closest('[data-workspace]');
  const scrolls = workspace && workspace.scrollHeight > workspace.clientHeight && getComputedStyle(workspace).overflowY === 'auto';
  return scrolls ? workspace : document.scrollingElement ?? document.documentElement;
}

/** Hangs the note under its words, or over them where the window ends first. Positions are the page column's, so scrolling needs no update. */
function hang(el: HTMLElement, wrapper: HTMLElement, { left, top, height }: PlacesNoteState['anchor'], mayFlip: boolean) {
  const page = wrapper.getBoundingClientRect();
  const frame = (el.offsetParent ?? wrapper).getBoundingClientRect();
  const view = window.visualViewport;
  const scale = view?.scale ?? 1;
  const seen = view ? { left: visibleViewportOrigin(view).left, width: view.width } : { left: 0, width: window.innerWidth };
  const noteWidth = el.offsetWidth / scale;
  const noteHeight = el.offsetHeight / scale;
  const [wordsLeft, wordsTop] = [page.left + (page.width * left) / 100, page.top + (page.height * top) / 100];
  const wordsBottom = wordsTop + (page.height * height) / 100;
  const edge = { left: Math.max(frame.left, seen.left + 8 / scale), right: Math.min(frame.right, seen.left + seen.width - 8 / scale) };
  // A note wider than what it hangs under starts at its left; on a page's right side it moves in just enough to fit.
  const x = Math.max(edge.left, Math.min(wordsLeft, edge.right - noteWidth));
  const under = wordsBottom + GAP / scale;
  const over = wordsTop - GAP / scale - noteHeight;
  const flips = mayFlip && under + noteHeight > window.innerHeight - roomFor().below && over > (getStickyToolShellRect()?.bottom ?? 0);
  el.style.left = `${x - frame.left}px`;
  el.style.top = `${(flips ? over : under) - frame.top}px`;
}

/** Moves the document so the hung note lands where it was on the screen, holding it still meanwhile. Returns a stop. */
function travel(el: HTMLElement, before: DOMRect, wordsHeight: number): () => void {
  const scroller = scrollerOf(el);
  const hung = el.getBoundingClientRect();
  const { above, below } = roomFor();
  const rest = restTop(before.top, {
    top: (getStickyToolShellRect()?.bottom ?? 0) + above, bottom: window.innerHeight - below, noteHeight: hung.height, placeHeight: wordsHeight + GAP,
  });
  const start = scroller.scrollTop;
  const end = Math.max(0, Math.min(start + hung.top - rest, scroller.scrollHeight - scroller.clientHeight));
  if (Math.abs(end - start) < 1) return () => {};
  const scrollTo = (top: number) => scroller.scrollTo({ top, behavior: 'instant' });
  if ((window.visualViewport?.scale ?? 1) > 1.01) {
    // Pinch-zoomed, the browser's own reveal is the one that knows both viewports (MOBI-25, Sign's useFieldNavigation).
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    return () => {};
  }
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    scrollTo(end);
    return () => {};
  }

  const { left, top } = el.style;
  const landing = hung.top - (end - start);
  const pin = (at: number) => {
    el.style.left = `${before.left + (hung.left - before.left) * at}px`;
    el.style.top = `${before.top + (landing - before.top) * at}px`;
  };
  let frame = 0;
  let began: number | null = null;
  const stop = () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('wheel', land);
    window.removeEventListener('touchstart', land);
    Object.assign(el.style, { position: '', left, top });
  };
  const land = () => { scrollTo(end); stop(); };
  const step = (now: number) => {
    began ??= now;
    const t = Math.min(1, (now - began) / travelMs(end - start));
    scrollTo(start + (end - start) * eased(t));
    pin(eased(t));
    if (t < 1) frame = requestAnimationFrame(step);
    else stop();
  };
  // Fixed while it travels: a note moved against the scroll, frame by frame, trembles on a phone.
  el.style.position = 'fixed';
  pin(0);
  frame = requestAnimationFrame(step);
  // A scroll or a touch on the way (a trackpad still gliding, say) lands it at once: stopped halfway, the note would be off the screen.
  window.addEventListener('wheel', land, { passive: true });
  window.addEventListener('touchstart', land, { passive: true });
  return stop;
}

/**
 * PDK-227: keeps the note under its words, and when it goes to another place moves the document rather than the note,
 * so the buttons stay under the pointer. Written straight to the DOM, like every other moving thing in the editor.
 */
export default function useNoteTravel(note: PlacesNoteState, getPageWrapper: (pageIndex: number) => HTMLElement | null) {
  const ref = useRef<HTMLDivElement | null>(null);
  const at = useRef<string | null>(null);
  const travelled = useRef(false);
  const stopMoving = useRef(() => {});
  const { anchor, stop, text } = note;

  const rehang = useRef(() => {});
  rehang.current = () => {
    const wrapper = getPageWrapper(anchor.pageIndex);
    if (ref.current && wrapper) hang(ref.current, wrapper, anchor, !travelled.current);
  };

  useLayoutEffect(() => {
    const el = ref.current;
    const wrapper = getPageWrapper(anchor.pageIndex);
    if (!el || !wrapper) return;
    const before = el.getBoundingClientRect();
    // Still on the way when its words change (Cover pressed early): it carries on from where it is.
    const goes = el.style.position === 'fixed' || (at.current !== null && at.current !== stop);
    at.current = stop;
    travelled.current ||= goes;
    stopMoving.current();
    rehang.current();
    stopMoving.current = goes ? travel(el, before, (wrapper.getBoundingClientRect().height * anchor.height) / 100) : () => {};
  }, [stop, text, anchor.pageIndex, anchor.left, anchor.top, anchor.width, anchor.height]);

  useLayoutEffect(() => {
    const frame = ref.current?.offsetParent;
    const resized = new ResizeObserver(() => { if (ref.current?.style.position !== 'fixed') rehang.current(); });
    if (frame) resized.observe(frame);
    return () => { resized.disconnect(); stopMoving.current(); };
  }, []);
  useVisualViewportScale(() => { if (ref.current?.style.position !== 'fixed') rehang.current(); });

  return ref;
}
