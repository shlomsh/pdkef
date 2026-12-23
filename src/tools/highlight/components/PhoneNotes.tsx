import type { ComponentProps } from 'preact';
import { useState } from 'preact/hooks';
import { useUndoWindow } from '#shell/useUndoWindow.ts';
import type { NoteWriterController } from '../hooks/useNoteWriter.ts';
import { paneNotes } from '../lib/notes/notePane.ts';
import type { UnsavedNote } from '../lib/notes/phoneWriting.ts';
import NotePane from './NotePane.tsx';
import NoteWriter from './NoteWriter.tsx';

/**
 * PDK-229: a phone's notes, in one sheet at the foot of the screen: the pane reads them and the writer takes its place to write one.
 * The writer stays mounted at any width, so a turned tablet never loses the words in it, nor the Undo that gives them back; the cards
 * are narrow-only.
 */
export default function PhoneNotes({ writer, wide, onRewrite, ...pane }: Omit<ComponentProps<typeof NotePane>, 'writing' | 'unsaved' | 'onRewrite'> & {
  writer: NoteWriterController;
  wide: boolean;
  onRewrite(unsaved: UnsavedNote): void;
}) {
  // What a Cancel left unsaved, kept as long as its Undo shows (guidelines §6).
  const [unsaved, setUnsaved] = useState<UnsavedNote | null>(null);
  const undoWindow = useUndoWindow(() => setUnsaved(null));
  const noteOf = (id: string) => paneNotes(pane.elements, id).find((note) => note.id === id);
  const forget = () => { undoWindow.stop(); setUnsaved(null); };
  const { target } = writer;
  // Nothing to give the words back to while the highlight is deleted; an undone delete brings the offer back too.
  const offered = unsaved && pane.elements.some((el) => el.id === unsaved.noteId || el.id === unsaved.markId) ? unsaved : null;
  const save: typeof pane.onSave = (id, patch) => {
    // The highlight has newer words now: the old ones must not write over them.
    if (unsaved && (id === unsaved.noteId || noteOf(id)?.markId === unsaved.markId)) forget();
    pane.onSave(id, patch);
  };
  return (
    <>
      {(!wide || offered) && <NotePane {...pane} activeElementId={wide ? null : pane.activeElementId} onSave={save} writing={target !== null}
        unsaved={offered !== null} onRewrite={() => { forget(); if (offered) onRewrite(offered); }} />}
      <NoteWriter writer={writer} messages={pane.messages} labels={pane.labels} note={target ? noteOf(target.id) : undefined}
        onSave={save} onDiscard={pane.onDiscard} onReturnFocus={pane.onReturnFocus}
        onUnsaved={({ id, isNew }, words) => { setUnsaved({ noteId: id, markId: noteOf(id)?.markId ?? null, isNew, words }); undoWindow.start(); }} />
    </>
  );
}
