import { Bug } from 'lucide-preact';
import styles from '#editor-ui/SignToolbar.module.css';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import barStyles from './RedactToolbar.module.css';

/**
 * Opens the box for a few words on the page itself. With a mouse and a wide enough row only: a phone's two rows have no place
 * for one more, and `desktop-download` keeps it out of the counts in a narrow window.
 */
export default function FeedbackButton({ onClick }: { onClick: (() => void) | null }) {
  const { leaving: t } = useRedactMessages();
  return (
    <button type="button" className={`${styles.button} ${styles['desktop-download']} ${barStyles.feedback}`} onClick={onClick ?? undefined} disabled={onClick === null} title={t.feedbackHint} data-optional-control="feedback">
      <Bug size={18} aria-hidden="true" />
      <span className={styles.label}>{t.feedback}</span>
    </button>
  );
}
