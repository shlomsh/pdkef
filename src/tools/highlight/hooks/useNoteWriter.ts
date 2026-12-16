import { useEffect, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import { visibleViewportOrigin } from '#editor-ui/hooks/visualViewportClamp.ts';
import { writerFrame, type NoteTarget } from '../lib/notes/noteWriter.ts';

export interface NoteWriterController {
  dialog: RefObject<HTMLDialogElement>;
  field: RefObject<HTMLTextAreaElement>;
  target: NoteTarget | null;
  open(target: NoteTarget): void;
  close(): void;
}

/**
 * READ-19: the phone's writing page. `open` runs inside the tap and focuses the field synchronously, or iOS raises no keyboard.
 * The focus never scrolls, and while open the page follows the visible slice: iOS still scrolls the page under it as the
 * keyboard rises, which would carry the fixed header, with its Comment button, off the top (READ-15, iOS 27 Simulator).
 */
export function useNoteWriter(): NoteWriterController {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [target, setTarget] = useState<NoteTarget | null>(null);
  const unpin = useRef<() => void>(() => {});
  useEffect(() => () => unpin.current(), []);
  const pin = (box: HTMLDialogElement) => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const place = () => {
      const frame = writerFrame({ rectTop: box.getBoundingClientRect().top, styleTop: parseFloat(box.style.top) || 0,
        originTop: visibleViewportOrigin(viewport).top, height: viewport.height });
      box.style.top = `${frame.top}px`;
      box.style.height = `${frame.height}px`;
    };
    viewport.addEventListener('resize', place);
    viewport.addEventListener('scroll', place);
    window.addEventListener('scroll', place);
    unpin.current = () => {
      viewport.removeEventListener('resize', place);
      viewport.removeEventListener('scroll', place);
      window.removeEventListener('scroll', place);
      box.style.top = '';
      box.style.height = '';
      unpin.current = () => {};
    };
    place();
  };
  const open = (next: NoteTarget) => {
    const box = dialog.current;
    const input = field.current;
    if (!box || !input) return;
    input.value = next.comment;
    if (!box.open) { box.showModal(); pin(box); }
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
    setTarget(next);
  };
  const close = () => {
    unpin.current();
    if (dialog.current?.open) dialog.current.close();
    setTarget(null);
  };
  return { dialog, field, target, open, close };
}
