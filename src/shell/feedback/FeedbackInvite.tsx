import { useState } from 'preact/hooks';
import type { ToolId } from '#lib/app/toolIds.ts';
import type { FeedbackMomentName } from '#lib/telemetry/feedbackSchema.ts';
import dialogStyles from '../Dialog.module.css';
import FeedbackDialog from './FeedbackDialog.tsx';
import { feedbackWords } from './feedbackMessages.ts';
import FeedbackWindow from './FeedbackWindow.tsx';
import styles from './Feedback.module.css';

/** The buttons of the invitation; `close` is the X. */
export type InviteButton = 'tell_team' | 'just_browsing' | 'not_now' | 'close';
interface InviteProps {
  tool: ToolId;
  /** A Feedback button opens the form itself. */
  moment: Exclude<FeedbackMomentName, 'button' | 'page' | 'leaving'>;
  onClose: () => void;
  /** Which button was tapped. Escape and a click outside are none. */
  onTap?: (button: InviteButton) => void;
}

/** The invitation, a window in the middle with three answers (PDK-299), and the form once a person says yes. */
export default function FeedbackInvite({ onTap, ...props }: InviteProps) {
  const [writing, setWriting] = useState(false);
  return writing ? <FeedbackDialog {...props} /> : <Ask {...props} onTap={(button) => { onTap?.(button); if (button === 'tell_team') setWriting(true); else props.onClose(); }} />;
}

function Ask({ moment, onClose, onTap }: Omit<InviteProps, 'onTap'> & { onTap: (button: InviteButton) => void }) {
  const t = feedbackWords();
  const { title, body } = t.invite[moment];
  const white = `${dialogStyles.button} ${styles.plain}`;
  return (
    <FeedbackWindow title={title} lead={body} onClose={onClose} onX={() => onTap('close')}>
      <div class={`${dialogStyles.body} ${styles.body}`}>
        <div class={styles.answers}>
          <button type="button" class={`${dialogStyles.button} ${dialogStyles.primary}`} onClick={() => onTap('tell_team')}>{t.inviteOpen}</button>
          <div class={styles.outs}>
            <button type="button" class={white} onClick={() => onTap('just_browsing')}>{t.inviteBrowsing}</button>
            <button type="button" class={white} onClick={() => onTap('not_now')}>{t.notNow}</button>
          </div>
        </div>
      </div>
    </FeedbackWindow>
  );
}
