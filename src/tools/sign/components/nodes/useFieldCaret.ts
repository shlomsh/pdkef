import { useEffect, useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import { combCharacters } from '#editor/text/comb.js';

type TextField = HTMLInputElement | HTMLTextAreaElement;

/** Longer than a tap, shorter than the half second iOS waits before its magnifier. */
const HOLD_MS = 300;
/** iOS can take a touch over without ever saying it ended: over once the caret has rested this long. */
const REST_MS = 1000;

/**
 * Whether a finger is held on the field. iOS then moves a cursor of its own
 * under the finger, painted in `caret-color`, so ours gives way to it.
 */
function useFingerHeld(ref: RefObject<TextField>, enabled: boolean): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return undefined;
    let hold = 0;
    let rest = 0;
    let takenOver = false;
    const end = () => {
      clearTimeout(hold);
      clearTimeout(rest);
      takenOver = false;
      setHeld(false);
    };
    const start = () => {
      end();
      hold = window.setTimeout(() => setHeld(true), HOLD_MS);
    };
    const waitForRest = () => {
      clearTimeout(rest);
      rest = window.setTimeout(end, REST_MS);
    };
    const cancel = () => {
      takenOver = true;
      waitForRest();
    };
    const moved = () => {
      if (takenOver) waitForRest();
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', cancel);
    el.addEventListener('input', end);
    document.addEventListener('selectionchange', moved);
    return () => {
      end();
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', cancel);
      el.removeEventListener('input', end);
      document.removeEventListener('selectionchange', moved);
    };
  }, [enabled]);
  return held;
}

/**
 * Tracks the live caret of a text field that draws its own, shared by
 * TextNode.tsx (a placed text box) and FieldSlot.tsx (an empty slot) so the
 * two can never drift. Both positions are null while the field has no focus.
 *
 * - `caretIndex`, for a comb: the cell the next character lands in. The
 *   browser's own caret sits at the unspaced text position instead, mid-field
 *   on an RTL form, so CombCells.tsx draws this one.
 * - `textCaret`, for any other field: the offset TextCaret.tsx draws at. Null
 *   while a range is selected: a selection has no caret, and iOS paints its
 *   handles in `caret-color`, so the browser's colour has to come back then.
 *   Null while a finger is held on the field too (useFingerHeld).
 *
 * `selectionchange` is what catches a caret moved by something none of the
 * element's own events cover (a keyboard's suggestion bar, the iOS loupe).
 */
export function useFieldCaret(ref: RefObject<TextField>, comb: boolean): {
  caretIndex: number | null;
  textCaret: number | null;
  /** Spread onto the input/textarea. */
  caretEvents: {
    onFocus: () => void;
    onBlur: () => void;
    onKeyUp: () => void;
    onClick: () => void;
    onSelect: () => void;
  };
  /** Call after the element's own onInput handling. */
  sync: () => void;
} {
  const [focused, setFocused] = useState(false);
  const [caretIndex, setCaretIndex] = useState<number | null>(null);
  const [textCaret, setTextCaret] = useState<number | null>(null);

  const sync = () => {
    const el = ref.current;
    const live = !!el && document.activeElement === el;
    setFocused(live);
    const start = live ? el.selectionStart ?? 0 : null;
    // comb cells are graphemes (combCharacters splits on \p{M}+|\P{M}\p{M}*,
    // keeping a base letter and its nikud in one cell), but selectionStart
    // counts UTF-16 code units - with a base+combining-mark string typed,
    // that lands the caret cells ahead of where the next character belongs.
    // Re-derive the index by re-splitting the text up to the caret through
    // comb.js's own function, so the two can never disagree on what a cell is.
    setCaretIndex(live && comb ? combCharacters({ text: el.value.slice(0, start!) }).length : null);
    setTextCaret(live && !comb && el.selectionEnd === start ? start : null);
  };

  // Not `sync`: a window that loses focus leaves its field the active element.
  const hide = () => {
    setFocused(false);
    setCaretIndex(null);
    setTextCaret(null);
  };

  // Only the focused field listens: a long form has a hundred of them.
  useEffect(() => {
    if (!focused) return undefined;
    sync();
    document.addEventListener('selectionchange', sync);
    return () => document.removeEventListener('selectionchange', sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, comb]);

  const held = useFingerHeld(ref, focused && !comb);

  return {
    caretIndex,
    textCaret: held ? null : textCaret,
    caretEvents: { onFocus: sync, onBlur: hide, onKeyUp: sync, onClick: sync, onSelect: sync },
    sync,
  };
}
