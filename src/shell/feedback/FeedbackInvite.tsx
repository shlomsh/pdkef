import { X } from 'lucide-preact';
import { useRef, useState } from 'preact/hooks';
import type { ToolId } from '#lib/app/toolIds.ts';
import type { FeedbackMomentName } from '#lib/telemetry/feedbackSchema.ts';
import dialogStyles from '../Dialog.module.css';
import { useModalDialog } from '../useModalDialog.ts';
import FeedbackDialog from './FeedbackDialog.tsx';
import { feedbackWords } from './feedbackMessages.ts';
import styles from './Feedback.module.css';

interface InviteProps { tool: ToolId; moment: FeedbackMomentName; onClose: () => void }

/** The invitation, a window in the middle with three answers (PDK-299), and the form once a person says yes. */
export default function FeedbackInvite(props: InviteProps) {
  const [writing, setWriting] = useState(false);
  return writing ? <FeedbackDialog {...props} /> : <Ask {...props} onYes={() => setWriting(true)} />;
}

function Ask({ moment, onClose, onYes }: InviteProps & { onYes: () => void }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  useModalDialog(ref, true, onClose, { escape: 'cancel' });
  const t = feedbackWords();
  const { title, body } = t.invite[moment];
  const white = `${dialogStyles.button} ${styles.plain}`;
  return (
    <dialog ref={ref} class={`${dialogStyles.dialog} ${dialogStyles.narrow} ${styles.dialog}`} aria-labelledby="feedback-ask-title"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div class={dialogStyles.header}>
        <h3 id="feedback-ask-title" class={styles.title} tabIndex={-1} autofocus>{title}</h3>
        <button type="button" class={dialogStyles.close} aria-label={t.close} onClick={onClose}><X size={18} aria-hidden="true" /></button>
      </div>
      <div class={`${dialogStyles.body} ${styles.body}`}>
        <p class={styles.text}>{body}</p>
        <div class={styles.answers}>
          <button type="button" class={`${dialogStyles.button} ${dialogStyles.primary}`} onClick={onYes}>{t.inviteOpen}</button>
          <button type="button" class={white} onClick={onClose}>{t.inviteBrowsing}</button>
          <button type="button" class={white} onClick={onClose}>{t.notNow}</button>
        </div>
      </div>
    </dialog>
  );
}
