import { Bug } from 'lucide-preact';
import styles from '#editor-ui/SignToolbar.module.css';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import barStyles from './RedactToolbar.module.css';

/**
 * Opens the box for a few words on the page itself. On a wide enough desktop only: a phone's two rows have no place for one
 * more, and `desktop-download` keeps it out of their counts.
 */
export default function FeedbackButton({ onClick }: { onClick: () => void }) {
  const { leaving: t } = useRedactMessages();
  return (
    <button type="button" className={`${styles.button} ${styles['desktop-download']} ${barStyles.feedback}`} onClick={onClick} title={t.feedbackHint} data-optional-control="feedback">
      <Bug size={18} aria-hidden="true" />
      <span className={styles.label}>{t.feedback}</span>
    </button>
  );
}
