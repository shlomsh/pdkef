import { useEffect, useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import { combCharacters } from '#editor/text/comb.js';

type TextField = HTMLInputElement | HTMLTextAreaElement;

/** The longest gap between the two touches of a double-tap, and how long iOS then takes to select the word. */
const DOUBLE_TAP_MS = 400;
const SELECTING_MS = 700;

/**
 * True from the second touch of a double-tap until iOS has selected the word.
 * iOS leaves its Cut, Copy and Paste menu closed when `caret-color` changes in
 * the moment a word becomes selected, so the browser's colour has to be back
 * before that (iPhone simulator, iOS 27.2). Never timed from `touchend`: after
 * a tap iOS can hold that back until the next touch.
 */
function useDoubleTapped(ref: RefObject<TextField>, enabled: boolean): boolean {
  const [selecting, setSelecting] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return undefined;
    let last = -Infinity;
    let timer = 0;
    const touched = () => {
      const now = Date.now();
      if (now - last <= DOUBLE_TAP_MS) {
        clearTimeout(timer);
        setSelecting(true);
        timer = window.setTimeout(() => setSelecting(false), SELECTING_MS);
      }
      last = now;
    };
    el.addEventListener('touchstart', touched, { passive: true });
    return () => {
      clearTimeout(timer);
      setSelecting(false);
      el.removeEventListener('touchstart', touched);
    };
  }, [enabled]);
  return selecting;
}

/**
 * Tracks the live caret of a text field that draws its own, shared by
 * TextNode.tsx (a placed text box) and FieldSlot.tsx (an empty slot) so the
 * two can never drift. Both positions are null while the field has no focus.
 *
 * - `caretIndex`, for a comb: the cell the next character lands in. The
 *   browser's own caret sits at the unspaced text position instead, mid-field
 *   on an RTL form, so CombCells.tsx draws this one.
 * - `textCaret`, for any other field whose face needs it (`drawn`,
 *   caretOutgrowsLine): the offset TextCaret.tsx draws at. Null
 *   while a range is selected: a selection has no caret, and iOS paints its
 *   handles in `caret-color`, so the browser's colour has to come back then.
 *
 * `selectionchange` is what catches a caret moved by something none of the
 * element's own events cover (a keyboard's suggestion bar, the iOS loupe).
 */
export function useFieldCaret(ref: RefObject<TextField>, { comb, drawn }: { comb: boolean; drawn: boolean }): {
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

  const selecting = useDoubleTapped(ref, drawn && !comb);

  return {
    caretIndex,
    textCaret: drawn && !selecting ? textCaret : null,
    caretEvents: { onFocus: sync, onBlur: hide, onKeyUp: sync, onClick: sync, onSelect: sync },
    sync,
  };
}
