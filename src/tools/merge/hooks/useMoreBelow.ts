import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect } from 'preact/hooks';

/** Marks a scroller that has more below what it shows, so its foot fades. */
function markMore(scroll: HTMLElement): void {
  scroll.toggleAttribute('data-more', scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight - 2);
}

/**
 * Keeps `data-more` on a scrolling list of files while rows wait below, by
 * attribute (no render), after every render, scroll and resize: the phone's
 * chips (Shlomi, 2026-12-17, on his iPhone: two rows in view, the rest scroll
 * up into the window) and the desktop rail's list.
 */
export function useMoreBelow(scrollRef: RefObject<HTMLElement>): void {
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
}
