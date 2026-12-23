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
 * The writer stays mounted at any width, so a turn of the phone never loses the words in it; only the pane is narrow-only.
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
  return (
    <>
      {!wide && <NotePane {...pane} writing={target !== null} unsaved={unsaved !== null} onRewrite={() => { forget(); if (unsaved) onRewrite(unsaved); }} />}
      <NoteWriter writer={writer} messages={pane.messages} labels={pane.labels} note={target ? noteOf(target.id) : undefined}
        onSave={pane.onSave} onDiscard={pane.onDiscard} onReturnFocus={pane.onReturnFocus}
        onUnsaved={({ id, isNew }, words) => { setUnsaved({ noteId: id, markId: noteOf(id)?.markId ?? null, isNew, words }); undoWindow.start(); }} />
    </>
  );
}
