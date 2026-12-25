import { useEffect, useState } from 'preact/hooks';
import { isTypingTarget } from '#lib/history/isTypingTarget.ts';

export { isTypingTarget };

/**
 * View state for "show the page as it was": switched or held by a Peek
 * button (`setPeekAll`), or held with the Space key. Never written to
 * elements, history or the draft. Space is released when the window loses
 * focus, since the keyup would never arrive.
 *
 * Switched on (PDK-188), it ends with the next press or key that does anything
 * else, so no edit is ever made on the page as it was. Scrolling keeps it: a
 * finger ends it with a tap, or at once when it would draw (`armed`) or is on
 * a box, which it could move.
 */
export default function usePeekAll(armed: boolean) {
  const [peekAll, setPeekAll] = useState(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      if ((e.target as HTMLElement | null)?.tagName !== 'BUTTON') e.preventDefault();
      setPeekAll(true);
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') setPeekAll(false); };
    const release = () => setPeekAll(false);
    document.addEventListener('keydown', down);
    document.addEventListener('keyup', up);
    window.addEventListener('blur', release);
    return () => {
      document.removeEventListener('keydown', down);
      document.removeEventListener('keyup', up);
      window.removeEventListener('blur', release);
    };
  }, []);
  useEffect(() => {
    if (!peekAll) return undefined;
    const end = (e: Event) => {
      if (!(e.target instanceof Element && e.target.closest('[data-peek-button]'))) setPeekAll(false);
    };
    const onBox = (e: Event) => e.target instanceof Element && e.target.closest('[data-redact-box-id]') !== null;
    const press = (e: PointerEvent) => { if (armed || e.pointerType !== 'touch' || onBox(e)) end(e); };
    const key = (e: KeyboardEvent) => {
      const edits = e.key.length === 1 || ['Escape', 'Backspace', 'Delete'].includes(e.key) || (e.key.startsWith('Arrow') && onBox(e));
      if (e.key !== ' ' && edits) setPeekAll(false);
    };
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('click', end, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('click', end, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [peekAll, armed]);
  return { peekAll, setPeekAll };
}
