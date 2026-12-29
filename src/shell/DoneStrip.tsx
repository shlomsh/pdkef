import type { ComponentChildren, JSX } from 'preact';
import { X } from 'lucide-preact';
import OpeningLogo from './OpeningLogo.tsx';
import styles from './DoneStrip.module.css';

export interface DoneStripProps extends Omit<JSX.HTMLAttributes<HTMLElement>, 'class' | 'className' | 'label' | 'children'> {
  label: string;
  closeLabel?: string;
  /** Left out while there is nothing to close yet: a save still running. */
  onClose?: () => void;
  /** A file has just been saved: the logo opens beside the message. */
  saved?: boolean;
  className?: string;
  children?: ComponentChildren;
}

/**
 * The done state pinned under a sticky toolbar card (its positioned parent):
 * a labelled section with a close button, the tool's own rows as children.
 * Shared by Redact and Merge (MERGE-24, 2026-10-23); each tool owns its contents.
 */
export default function DoneStrip({ label, closeLabel, onClose, saved = false, className, children, ...rest }: DoneStripProps) {
  const cls = [styles.strip, !onClose && styles.open, saved && styles.saved, className].filter(Boolean).join(' ');
  return (
    <section {...rest} class={cls} aria-label={label}>
      {onClose && (
        <button type="button" class={styles.close} aria-label={closeLabel} onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      )}
      {saved && <span class={styles.bird}><OpeningLogo /></span>}
      {children}
    </section>
  );
}
