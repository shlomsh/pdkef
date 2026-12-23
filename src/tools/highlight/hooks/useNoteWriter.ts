import { useEffect, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import { visibleViewportOrigin } from '#editor-ui/hooks/visualViewportClamp.ts';
import { sheetFrame, type NoteTarget } from '../lib/notes/noteWriter.ts';
import { findColumn, glideBack, glideToPassage } from '../lib/notes/revealPassage.ts';

export interface NoteWriterController {
  dialog: RefObject<HTMLDialogElement>;
  sheet: RefObject<HTMLDivElement>;
  field: RefObject<HTMLTextAreaElement>;
  target: NoteTarget | null;
  /** `words` is what the field starts with when it is not the saved comment: words a Cancel left unsaved. */
  open(target: NoteTarget, words?: string): void;
  close(): void;
}

/**
 * PDK-229: writing in the phone's note sheet. `open` runs inside the tap and focuses the field synchronously, or iOS raises
 * no keyboard. The dialog is a clear box over the visible slice of the screen with the sheet at its foot, so the sheet rests on
 * the keyboard. iOS scrolls the page under fixed elements, with no viewport event when the page itself scrolls (READ-18), so
 * the box is placed by measuring, on every viewport event and page scroll.
 */
export function useNoteWriter(passageOf: (id: string) => HTMLElement | null): NoteWriterController {
  const dialog = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [target, setTarget] = useState<NoteTarget | null>(null);
  const reveal = useRef(() => {});
  reveal.current = () => { if (target && sheet.current) glideToPassage(passageOf(target.id), sheet.current.getBoundingClientRect().top); };
  const unpin = useRef<() => void>(() => {});
  useEffect(() => () => unpin.current(), []);
  useEffect(() => { reveal.current(); }, [target]);
  const pin = (box: HTMLDialogElement) => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const place = () => {
      const { top, height } = sheetFrame({ rectTop: box.getBoundingClientRect().top, styleTop: parseFloat(box.style.top) || 0,
        originTop: visibleViewportOrigin(viewport).top, height: viewport.height, room: window.innerHeight });
      box.style.top = `${top}px`;
      box.style.height = `${height}px`;
    };
    // The keyboard, and a phone turned, move the visible slice and with it the room for the passage.
    const follow = () => { place(); reveal.current(); };
    // The page is fitted to a turned screen after the screen's own event, and the field grows as it fills.
    const resized = new ResizeObserver(() => reveal.current());
    for (const node of [findColumn(), sheet.current]) if (node) resized.observe(node);
    viewport.addEventListener('resize', follow);
    viewport.addEventListener('scroll', follow);
    window.addEventListener('scroll', place);
    unpin.current = () => {
      resized.disconnect();
      viewport.removeEventListener('resize', follow);
      viewport.removeEventListener('scroll', follow);
      window.removeEventListener('scroll', place);
      box.style.top = '';
      box.style.height = '';
      unpin.current = () => {};
    };
    place();
  };
  const open = (next: NoteTarget, words = next.comment) => {
    const box = dialog.current;
    const input = field.current;
    if (!box || !input) return;
    input.value = words;
    if (!box.open) { box.showModal(); pin(box); }
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
    setTarget(next);
  };
  const close = () => {
    unpin.current();
    glideBack();
    if (dialog.current?.open) dialog.current.close();
    setTarget(null);
  };
  return { dialog, sheet, field, target, open, close };
}
