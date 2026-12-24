import { useEffect, useRef } from 'preact/hooks';
import { isTypingTarget } from '#lib/history/isTypingTarget.ts';

/**
 * Backspace and Delete remove the selected box wherever the focus is: a click on a box or on its toolbar leaves it on
 * the page or a button, not on the box. Typing and open dialogs keep their keys, and a focused box answers for itself
 * (RedactBox.tsx), which is what `defaultPrevented` leaves to it.
 */
export default function useDeleteKeys(remove: (() => void) | undefined) {
  const latest = useRef(remove);
  latest.current = remove;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Backspace' && e.key !== 'Delete') return;
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      if ((e.target as Element | null)?.closest?.('dialog, [role="dialog"]') || !latest.current) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
