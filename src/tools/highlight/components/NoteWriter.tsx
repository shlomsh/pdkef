import { useEffect, useState } from 'preact/hooks';
import type { SignMessages } from '#editor/registry/messages.ts';
import type { CommentPatch } from '#editor/highlight/commentCommit.ts';
import type { HighlightMessages } from '../messages.ts';
import type { NoteWriterController } from '../hooks/useNoteWriter.ts';
import type { PaneNote } from '../lib/notes/notePane.ts';
import { unsavedWords, writerSave, type NoteTarget } from '../lib/notes/noteWriter.ts';
import NoteMeta from './NoteMeta.tsx';
import pane from './NotePane.module.css';
import styles from './NoteWriter.module.css';

/** PDK-229: the phone's note sheet while a comment is written, new or old: the field, and Cancel and Save under it, right above the keyboard. */
export default function NoteWriter({ writer, messages, labels, note, onSave, onDiscard, onUnsaved, onReturnFocus }: {
  writer: NoteWriterController;
  messages: SignMessages;
  labels: HighlightMessages['notes'];
  note?: Pick<PaneNote, 'color' | 'pageIndex'>;
  onSave(id: string, patch: CommentPatch): void;
  onDiscard(id: string): void;
  /** The sheet closed on words that were not saved; called before a new note is dropped. */
  onUnsaved(target: NoteTarget, words: string): void;
  onReturnFocus?(id: string): void;
}) {
  const { target, field } = writer;
  const [blank, setBlank] = useState(true);
  useEffect(() => { setBlank(!field.current?.value.trim()); }, [target]);

  const finish = (id: string) => { writer.close(); onReturnFocus?.(id); };
  const save = () => {
    if (!target || !field.current) return;
    const result = writerSave(target, field.current.value, Date.now());
    if (result.kind === 'blocked') return;
    if (result.kind === 'save') onSave(target.id, result.patch);
    else if (result.kind === 'discard') onDiscard(target.id);
    finish(target.id);
  };
  const cancel = () => {
    if (!target || !field.current) return;
    const words = unsavedWords(target, field.current.value);
    if (words !== null) onUnsaved(target, words);
    if (target.isNew) onDiscard(target.id);
    finish(target.id);
  };
  // A tap beside the sheet closes it, but never on words: those wait for Save or Cancel.
  const outside = () => { if (target && field.current && unsavedWords(target, field.current.value) === null) cancel(); };

  return (
    <dialog ref={writer.dialog} class={styles.frame} data-note-writer dir={messages.dir} aria-label={messages.highlightCommentLabel}
      onClick={(event) => { if (event.target === event.currentTarget) outside(); }}
      onCancel={(event) => { event.preventDefault(); cancel(); }}>
      <div ref={writer.sheet} class={`${pane.surface} ${styles.sheet}`}>
        <textarea
          ref={field}
          data-note-writer-input
          class={styles.input}
          dir="auto"
          rows={2}
          aria-label={messages.highlightCommentLabel}
          placeholder={messages.highlightCommentPlaceholder}
          onTouchEnd={(event) => {
            // The keyboard is down and this tap brings it back: iOS's own focus would scroll the passage away.
            if (document.activeElement === event.currentTarget) return;
            event.preventDefault();
            event.currentTarget.focus({ preventScroll: true });
          }}
          onInput={(event) => setBlank(!event.currentTarget.value.trim())}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); save(); }
          }}
          onKeyUp={(event) => event.stopPropagation()}
        />
        <div class={styles.actions}>
          {note && <NoteMeta note={note} labels={labels} />}
          <button type="button" class={styles.cancel} onClick={cancel}>{messages.commentCancel}</button>
          <button type="button" class={styles.save} disabled={blank} onClick={save}>
            {target?.isNew ? messages.highlightCommentLabel : messages.commentSave}
          </button>
        </div>
      </div>
    </dialog>
  );
}
