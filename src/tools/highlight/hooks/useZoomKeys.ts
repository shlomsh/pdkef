import { useEffect } from 'preact/hooks';
import { isTypingTarget } from '#lib/history/isTypingTarget.ts';
import { keyAction } from '../lib/marker/keys.ts';
import { isZoomInput } from '../lib/zoom/fullscreen.ts';

/** Keys: mod+= / + / - / 0 zoom, handed to `step` and `actual` in full screen; the normal view leaves them to the
 * browser. */
export function useZoomKeys({ enabled, inFullscreen, step, actual }: {
  enabled: boolean; inFullscreen: boolean; step(dir: 1 | -1): void; actual(): void;
}) {
  useEffect(() => {
    if (!enabled || !inFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      const action = keyAction(e, { typing: isTypingTarget(e.target), layers: [] });
      if (!isZoomInput({ type: 'key', action })) return;
      e.preventDefault();
      if (action?.type === 'zoom') step(action.dir);
      else actual();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [enabled, inFullscreen, step, actual]);
}
