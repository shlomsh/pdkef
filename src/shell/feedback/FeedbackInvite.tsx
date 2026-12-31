import { useState } from 'preact/hooks';
import type { ToolId } from '#lib/app/toolIds.ts';
import type { FeedbackMomentName } from '#lib/telemetry/feedbackSchema.ts';
import dialogStyles from '../Dialog.module.css';
import FeedbackDialog from './FeedbackDialog.tsx';
import { feedbackWords } from './feedbackMessages.ts';
import FeedbackWindow from './FeedbackWindow.tsx';
import styles from './Feedback.module.css';

interface InviteProps {
  tool: ToolId;
  /** A Feedback button opens the form itself, and Redact's card asks inside itself. */
  moment: Exclude<FeedbackMomentName, 'button' | 'page' | 'leaving'>;
  onClose: () => void;
}

/** The invitation, a window in the middle with three answers (PDK-299), and the form once a person says yes. */
export default function FeedbackInvite(props: InviteProps) {
  const [writing, setWriting] = useState(false);
  return writing ? <FeedbackDialog {...props} /> : <Ask {...props} onYes={() => setWriting(true)} />;
}

function Ask({ moment, onClose, onYes }: InviteProps & { onYes: () => void }) {
  const t = feedbackWords();
  const { title, body } = t.invite[moment];
  const white = `${dialogStyles.button} ${styles.plain}`;
  return (
    <FeedbackWindow title={title} lead={body} onClose={onClose}>
      <div class={`${dialogStyles.body} ${styles.body}`}>
        <div class={styles.answers}>
          <button type="button" class={`${dialogStyles.button} ${dialogStyles.primary}`} onClick={onYes}>{t.inviteOpen}</button>
          <div class={styles.outs}>
            <button type="button" class={white} onClick={onClose}>{t.inviteBrowsing}</button>
            <button type="button" class={white} onClick={onClose}>{t.notNow}</button>
          </div>
        </div>
      </div>
    </FeedbackWindow>
  );
}
