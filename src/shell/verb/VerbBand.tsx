import type { ComponentChild } from 'preact';
import styles from './VerbBand.module.css';

/** A tool's verb as the picture across the empty sheet's top (DropzoneEmptyState's `band`). */
export default function VerbBand({ reaching = false, children }: {
  /** The scene ends with something beside its page. */
  reaching?: boolean;
  children: ComponentChild;
}) {
  return <div class={reaching ? `${styles.band} ${styles.reaching}` : styles.band}>{children}</div>;
}
