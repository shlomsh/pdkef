import { useEffect, useMemo, useRef } from 'preact/hooks';
import { fingersDown, startGesture, type GestureEvent } from '#lib/gestures/controller.ts';
import { positionAt, scrollFor, type Book } from '../lib/handle/pagePosition.ts';

/** How long the handle stays after the last scroll. */
const REST_MS = 1500;
/** The gap between the bar above the pages and the page shown under it. */
const GAP = 8;
/** A finger that moves less than this has tapped, and the document stays where it is. */
const TAP_PX = 4;

const yOf = (event: GestureEvent) => ('touches' in event && event.touches ? event.touches[0] ?? event.changedTouches[0] : event as MouseEvent).clientY;

interface PageHandleOptions {
  /** The page cards, headers and all. */
  pageRefs: { current: (HTMLElement | null)[] };
  numPages: number;
  workspaceRef: { current: HTMLElement | null };
  /** In full screen the workspace scrolls, else the window does. */
  fullscreen: boolean;
  /** Whether the handle is there at all. */
  active: boolean;
  pageLabel: (page: number) => string;
}

/**
 * The page handle's life (PageHandle.tsx): it follows the scroll, shows while the reader scrolls, and moves the document
 * while it is dragged. All of it is written straight to the DOM: a scroll or a drag never renders the workspace.
 */
export function usePageHandle(options: PageHandleOptions) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HTMLDivElement | null>(null);
  const bubbleRef = useRef<HTMLSpanElement | null>(null);
  const latest = useRef(options);
  latest.current = options;

  const api = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let dragging = false;
    /** The page last gone to and the scroll it gave: the last pages can share one scroll, which alone cannot say which was meant. */
    let gone: { page: number; scroll: number } | null = null;
    /** The scrolling workspace in full screen; null where the window scrolls. */
    const scroller = () => (latest.current.fullscreen ? latest.current.workspaceRef.current : null);
    const scrollNow = () => scroller()?.scrollTop ?? window.scrollY;
    const scrollTo = (top: number) => {
      const box = scroller();
      if (box) box.scrollTop = top;
      else window.scrollTo({ top, left: window.scrollX, behavior: 'instant' });
    };
    /** Where the pages start on screen: under the bar that stays above them. */
    const readingTop = () => {
      const { workspaceRef } = latest.current;
      const box = scroller();
      if (box) return box.getBoundingClientRect().top + (parseFloat(getComputedStyle(box).paddingTop) || 0);
      const bar = workspaceRef.current?.previousElementSibling?.querySelector<HTMLElement>('[data-tool-shell]');
      return bar ? (parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight + GAP : 0;
    };
    const book = (): Book => {
      const { pageRefs, numPages } = latest.current;
      const box = scroller() ?? document.documentElement;
      const [scroll, start] = [scrollNow(), readingTop()];
      return {
        count: numPages,
        topOf: (page) => (pageRefs.current[page]?.getBoundingClientRect().top ?? 0) + scroll - start,
        end: box.scrollHeight - box.clientHeight,
      };
    };
    const positionNow = () => (gone && Math.abs(gone.scroll - scrollNow()) < 1 ? gone.page : positionAt(scrollNow(), book()));
    const paint = (position: number) => {
      const { numPages, pageLabel } = latest.current;
      const page = Math.round(position) + 1;
      trackRef.current?.style.setProperty('--at', String(position / Math.max(1, numPages - 1)));
      handleRef.current?.setAttribute('aria-valuenow', String(page));
      handleRef.current?.setAttribute('aria-valuetext', pageLabel(page));
      if (bubbleRef.current) bubbleRef.current.textContent = pageLabel(page);
    };
    const rest = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { trackRef.current?.removeAttribute('data-shown'); }, REST_MS);
    };
    /** Whether pages are on screen: outside full screen the site goes on under them, and a pinch zoom carries a fixed handle away. */
    const inBook = () => {
      const { pageRefs, numPages, fullscreen } = latest.current;
      if (fullscreen) return true;
      if ((window.visualViewport?.scale ?? 1) > 1.01) return false;
      const [first, last] = [pageRefs.current[0], pageRefs.current[numPages - 1]].map((card) => card?.getBoundingClientRect());
      return !!first && !!last && first.top < window.innerHeight && last.bottom > readingTop();
    };
    /** Puts the handle where the reader is, without showing it. */
    const settle = () => {
      trackRef.current?.style.setProperty('--reading-top', `${readingTop()}px`);
      paint(positionNow());
    };
    const putAway = () => {
      clearTimeout(timer);
      trackRef.current?.removeAttribute('data-shown');
    };
    const follow = () => {
      if (dragging || !trackRef.current) return;
      if (!inBook()) { putAway(); return; }
      settle();
      trackRef.current.setAttribute('data-shown', '');
      rest();
    };
    /** Shows a page, its top at the top of the reading area. */
    const goTo = (page: number) => {
      const at = Math.min(latest.current.numPages - 1, Math.max(0, page));
      scrollTo(scrollFor(at, book()));
      gone = { page: at, scroll: scrollNow() };
      paint(at);
    };

    const onPress = (event: MouseEvent | TouchEvent) => {
      const track = trackRef.current;
      const handle = handleRef.current;
      if (!track || !handle || ('button' in event && event.button !== 0) || fingersDown(event) > 1) return;
      // No scroll, no text selection, and no mouse event after the touch.
      event.preventDefault();
      event.stopPropagation();
      const rect = handle.getBoundingClientRect();
      const from = yOf(event);
      const grip = from - rect.top;
      let moved = false;
      const { top, height } = track.getBoundingClientRect();
      const pages = latest.current.numPages - 1;
      dragging = true;
      clearTimeout(timer);
      track.setAttribute('data-dragging', '');
      const end = () => { dragging = false; track.removeAttribute('data-dragging'); rest(); };
      startGesture<number | null>({
        computePatch: (move) => {
          moved ||= Math.abs(yOf(move) - from) >= TAP_PX;
          return moved ? Math.min(1, Math.max(0, (yOf(move) - grip - top) / Math.max(1, height - rect.height))) * pages : null;
        },
        writeDOM: (position) => { if (position === null) return; scrollTo(scrollFor(position, book())); paint(position); },
        commit: (position) => { if (position != null) goTo(Math.round(position)); end(); },
        cancel: end,
      });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const { numPages } = latest.current;
      const now = Math.round(positionNow());
      // Down is on through the document, as the handle moves.
      const to: Record<string, number> = {
        ArrowDown: now + 1, ArrowRight: now + 1, ArrowUp: now - 1, ArrowLeft: now - 1, PageDown: now + 10, PageUp: now - 10, Home: 0, End: numPages - 1,
      };
      if (!(event.key in to)) return;
      event.preventDefault();
      goTo(to[event.key]);
    };
    return { follow, settle, putAway, onPress, onKeyDown };
  }, []);

  const { active, fullscreen, workspaceRef } = options;
  useEffect(() => {
    const target = fullscreen ? workspaceRef.current : window;
    if (!active || !target) return undefined;
    // Another view, another scroll: what the last one showed goes with it.
    api.settle();
    target.addEventListener('scroll', api.follow, { passive: true });
    return () => { target.removeEventListener('scroll', api.follow); api.putAway(); };
  }, [active, fullscreen, workspaceRef, api]);

  return { trackRef, handleRef, bubbleRef, onPress: api.onPress, onKeyDown: api.onKeyDown };
}
