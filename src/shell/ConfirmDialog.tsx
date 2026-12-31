import { useRef } from 'preact/hooks';
import { useModalDialog } from './useModalDialog.ts';
import type { ComponentChildren } from 'preact';
import styles from './Dialog.module.css';

interface ConfirmDialogProps {
  open: boolean;
  titleId: string;
  title: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  children?: ComponentChildren;
  cancelLabel?: string;
  /** The X. Null leaves it out, where the second button already says the same (Shlomi, 2026-12-31). */
  closeLabel?: string | null;
  /**
   * Escape, the close button and a click outside. Defaults to `onCancel`. Give it when the second button is a
   * real choice of its own (Redact's "Choose another file"), so leaving the dialog never makes that choice.
   */
  onDismiss?: () => void;
  /** 'danger' (default) for a question about losing something; 'neutral' when the main button only goes on. */
  tone?: 'danger' | 'neutral';
}

/**
 * The one confirmation dialog in the app. Sign, Redact and Unlock each carried a
 * hand-copied version of this markup, ref and effect, which is how their copy
 * and their Escape behaviour drifted apart in the first place; every tool now
 * gets the same dialog and only supplies the words.
 *
 * `showModal()`, not the `open` attribute: showModal promotes the dialog into
 * the browser's top layer, which paints above a real Fullscreen API element. A
 * plain `<dialog open>` renders in normal stacking and is invisible while the
 * editor workspace is in true full screen, whatever its z-index. The fallbacks
 * are for jsdom, which has no dialog implementation.
 *
 * Escape is captured rather than left to the dialog's own default so that in
 * full screen the press closes this dialog and nothing else: the browser's
 * Escape default (exit full screen) and the dialog's Escape otherwise race, and
 * full screen tends to win, leaving the confirmation orphaned open behind it.
 * stopImmediatePropagation also keeps the editors' global tool/selection Escape
 * handler from firing on the same press.
 */
export default function ConfirmDialog({
  open,
  titleId,
  title,
  confirmLabel,
  onCancel,
  onConfirm,
  children,
  cancelLabel = 'Cancel',
  closeLabel = 'Close dialog',
  onDismiss = onCancel,
  tone = 'danger',
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useModalDialog(dialogRef, open, onDismiss);

  return (
    <dialog
      ref={dialogRef}
      class={`${styles.dialog} ${styles.narrow}`}
      onClose={(event) => { if (open && !event.currentTarget.open) onDismiss(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onDismiss(); }}
      aria-labelledby={titleId}
    >
      <div class={styles.header}>
        <h3 id={titleId}>{title}</h3>
        {closeLabel && (
          <button type="button" class={styles.close} onClick={onDismiss} aria-label={closeLabel}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        )}
      </div>
      <div class={`${styles.body} ${styles['body-tight']}`}>
        <p class={styles['confirm-text']}>{children}</p>
      </div>
      <div class={styles.footer}>
        <button type="button" class={`${styles.button} ${styles.secondary}`} onClick={onCancel}>
          {cancelLabel}
        </button>
        <button
          type="button"
          class={`${styles.button} ${styles.primary}${tone === 'danger' ? ` ${styles.danger}` : ''}`}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
