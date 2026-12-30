import { X } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useLayoutEffect, useRef } from 'preact/hooks';
import dialogStyles from '../Dialog.module.css';
import { useModalDialog } from '../useModalDialog.ts';
import { feedbackWords } from './feedbackMessages.ts';
import styles from './Feedback.module.css';

/**
 * The window both the invitation and the form are drawn in: a click outside, Escape and the X close it. Drawn at the end
 * of the page, since an error card is read out again by a screen reader whenever something inside it changes.
 */
export default function FeedbackWindow({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  useModalDialog(ref, true, onClose, { escape: 'cancel' });
  useLayoutEffect(() => {
    const dialog = ref.current;
    // Closed before it is taken away, or the browser does not give the focus back to where it was.
    return () => dialog?.close?.();
  }, []);
  useLayoutEffect(() => { heading.current?.focus(); }, [title]);
  return createPortal(
    <dialog ref={ref} class={`${dialogStyles.dialog} ${dialogStyles.narrow} ${styles.dialog}`} aria-labelledby="feedback-title"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div class={dialogStyles.header}>
        <h3 ref={heading} id="feedback-title" class={styles.title} tabIndex={-1} autofocus>{title}</h3>
        <button type="button" class={dialogStyles.close} aria-label={feedbackWords().close} onClick={onClose}><X size={18} aria-hidden="true" /></button>
      </div>
      {children}
    </dialog>,
    document.body,
  );
}
