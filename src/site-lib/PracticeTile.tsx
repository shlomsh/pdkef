import type { PracticeDocument } from './sampleDocument.ts';
import styles from './PracticeTile.module.css';

/** A practice document as a sheet standing in a folder, whose pocket says what it is and where it opens. */
export default function PracticeTile({ document, caption, label, lazy = false, slim = false, busy, onOpen }: {
  document: PracticeDocument;
  caption: string;
  /** The accessible name, where the visible text is not enough. */
  label?: string;
  /** For a tile below the first screen: its picture waits until it is near. */
  lazy?: boolean;
  /** A low row, as tall as its text needs, in place of the standing sheet. */
  slim?: boolean;
  busy: boolean;
  onOpen: () => void;
}) {
  return (
    <div class={slim ? `${styles.stand} ${styles.slim}` : styles.stand}>
      <button type="button" class={styles.folder} aria-label={label} disabled={busy} onClick={onOpen}>
        <img class={styles.preview} src={document.preview} alt="" width="595" height="640" loading={lazy ? 'lazy' : undefined} />
        <span class={styles.pocket}>
          <strong dir="ltr">{document.fileName}</strong>
          <span>{caption}</span>
        </span>
      </button>
    </div>
  );
}
