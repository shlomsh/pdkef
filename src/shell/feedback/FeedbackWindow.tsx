import { X } from 'lucide-preact';
import { render, type ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import dialogStyles from '../Dialog.module.css';
import { useModalDialog } from '../useModalDialog.ts';
import type { FeedbackFrameProps } from './FeedbackForm.tsx';
import { feedbackWords } from './feedbackMessages.ts';
import FeedbackTop from './FeedbackTop.tsx';
import styles from './Feedback.module.css';

/**
 * Draws its children at the end of the page. Not `createPortal`: that loads preact/compat, which changes what onFocus and
 * onChange listen to in the whole tool, and this window can open from any of them.
 */
function AtPageEnd({ children }: { children: ComponentChildren }) {
  const [host] = useState(() => document.createElement('div'));
  useLayoutEffect(() => {
    document.body.append(host);
    return () => { render(null, host); host.remove(); };
  }, []);
  useLayoutEffect(() => { render(children, host); });
  return null;
}

/**
 * The window both the invitation and the form are drawn in: a click outside, Escape and the X close it. Drawn at the end
 * of the page, since an error card is read out again by a screen reader whenever something inside it changes.
 */
export default function FeedbackWindow({ onClose, onX = onClose, children, ...top }: FeedbackFrameProps & {
  /** The X alone, when it has more to do than close. */
  onX?: () => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  useModalDialog(ref, true, onClose, { escape: 'cancel' });
  useLayoutEffect(() => {
    const dialog = ref.current;
    // Closed before it is taken away, or the browser does not give the focus back to where it was.
    return () => dialog?.close?.();
  }, []);
  useLayoutEffect(() => { heading.current?.focus(); }, [top.title]);
  return (
    <AtPageEnd>
      <dialog ref={ref} class={`${dialogStyles.dialog} ${dialogStyles.narrow} ${styles.dialog}`} aria-labelledby="feedback-title"
        // The tool's own shortcuts listen on the page: a key pressed here must not undo or delete the work behind it.
        onKeyDown={(event) => event.stopPropagation()}
        onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <button type="button" class={`${dialogStyles.close} ${styles.close}`} aria-label={feedbackWords().close} onClick={onX}><X size={18} aria-hidden="true" /></button>
        <FeedbackTop {...top} heading="h3" headingRef={heading} />
        {children}
      </dialog>
    </AtPageEnd>
  );
}
