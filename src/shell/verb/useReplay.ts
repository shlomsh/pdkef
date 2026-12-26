import type { RefObject } from 'preact';
import { useEffect } from 'preact/hooks';
import { createReplayer, isHover } from './replay';

/**
 * Replays the CSS animations inside `ref` when a mouse enters the empty sheet, and when the tab is shown
 * again. The keyframes do not exist under reduced motion, so there is nothing to replay; bail early anyway.
 */
export function useReplay(ref: RefObject<HTMLElement>): void {
  useEffect(() => {
    const box = ref.current;
    if (!box || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const replay = createReplayer(() => box.getAnimations({ subtree: true }));
    const sheet = box.closest('[data-empty-state]');
    const onEnter = (e: Event) => {
      if (isHover(e as PointerEvent)) replay();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') replay();
    };
    sheet?.addEventListener('pointerenter', onEnter);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      sheet?.removeEventListener('pointerenter', onEnter);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
}
