import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';

/** Marks a scroller that has more below what it shows, so its foot fades. */
function markMore(scroll: HTMLElement): void {
  scroll.toggleAttribute('data-more', scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight - 2);
}

/**
 * The phone's file chips (Shlomi, 2026-12-17, on his iPhone): they wrap like
 * a page, two rows in view, and the rest scroll up into the window. This only
 * keeps `data-more` on the window while rows wait below, by attribute (no
 * render), after every render, scroll and resize.
 */
export function useChipRows(): RefObject<HTMLDivElement> {
  const scrollRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (scrollRef.current) markMore(scrollRef.current);
  });

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return undefined;
    const update = () => markMore(scroll);
    scroll.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(scroll);
    return () => {
      observer?.disconnect();
      scroll.removeEventListener('scroll', update);
    };
  }, []);

  return scrollRef;
}
