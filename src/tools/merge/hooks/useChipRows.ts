import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'preact/hooks';
import { twoRowWidth } from '../lib/chipRows.ts';

const ROWS = 2;

/** Marks the scroller once it is slid to its end, so the end stops fading. */
function markEnd(scroll: HTMLElement): void {
  const atEnd = Math.abs(scroll.scrollLeft) + scroll.clientWidth >= scroll.scrollWidth - 2;
  scroll.toggleAttribute('data-at-end', atEnd);
}

/**
 * The phone's two rows of file chips (Shlomi, 2026-12-17): never more than
 * two, sliding sideways when the files outgrow the card. Measures after every
 * render and lets `twoRowWidth` decide how wide the rows are; `width` is
 * `undefined` while they fit the card, so they take its width as before.
 */
export function useChipRows(): {
  /** The sideways scroller around the rows. */
  scrollRef: RefObject<HTMLDivElement>;
  /** The wrapping rows themselves. */
  flowRef: RefObject<HTMLDivElement>;
  width: number | undefined;
} {
  const scrollRef = useRef<HTMLDivElement>(null);
  const flowRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | undefined>(undefined);
  const [, relayout] = useReducer((n: number) => n + 1, 0);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const flow = flowRef.current;
    if (!scroll || !flow) return;
    const style = getComputedStyle(scroll);
    const card = scroll.clientWidth - (parseFloat(style.paddingInlineStart) || 0) - (parseFloat(style.paddingInlineEnd) || 0);
    const next = twoRowWidth({
      chips: Array.from(flow.querySelectorAll<HTMLElement>('[data-chip]'), (chip) => chip.offsetWidth),
      after: Array.from(flow.querySelectorAll<HTMLElement>('[data-chip-add]'), (add) => add.offsetWidth),
      width: card,
      gap: parseFloat(getComputedStyle(flow).columnGap) || 0,
      rows: ROWS,
    });
    const wanted = next > card ? Math.ceil(next) : undefined;
    if (wanted !== width) setWidth(wanted);
    markEnd(scroll);
  });

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return undefined;
    const onScroll = () => markEnd(scroll);
    scroll.addEventListener('scroll', onScroll, { passive: true });
    if (typeof ResizeObserver === 'undefined') return () => scroll.removeEventListener('scroll', onScroll);
    const observer = new ResizeObserver(() => relayout(undefined));
    observer.observe(scroll);
    return () => {
      observer.disconnect();
      scroll.removeEventListener('scroll', onScroll);
    };
  }, []);

  return { scrollRef, flowRef, width };
}
