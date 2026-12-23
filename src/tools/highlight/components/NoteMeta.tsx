import { formatMessage } from '#lib/text/formatMessage.ts';
import type { HighlightMessages } from '../messages.ts';
import type { PaneNote } from '../lib/notes/notePane.ts';
import styles from './NotePane.module.css';

/** Which highlight a note belongs to, the same while it is read and while it is written: the mark's colour and its page. */
export default function NoteMeta({ note, labels }: { note: Pick<PaneNote, 'color' | 'pageIndex'>; labels: HighlightMessages['notes'] }) {
  return (
    <div class={styles.meta}>
      {note.color && <span class={styles.swatch} style={{ background: note.color }} />}
      {formatMessage(labels.page, { number: note.pageIndex + 1 })}
    </div>
  );
}
