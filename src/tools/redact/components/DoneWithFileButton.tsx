import { FileCheck } from 'lucide-preact';
import styles from '#editor-ui/SignToolbar.module.css';
import barStyles from './RedactToolbar.module.css';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';

/**
 * The one button about the whole file, apart from Undo and Redo, which are about one step: it asks whether to clear the file
 * or open another (`useDoneWithFile`). It took the place of Replace and Clear (Shlomi, 2027-01-01), so that anyone can see
 * there is a way to leave nothing behind. Never beside Download: it empties the work.
 */
export default function DoneWithFileButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  const { button, buttonMore } = useRedactMessages().clearing.clearFile;
  const name = button + buttonMore;
  return (
    <button type="button" className={styles.button} onClick={onClick} disabled={disabled} title={name} aria-label={name} data-done-with-file data-group-start>
      <FileCheck size={17} aria-hidden="true" />
      <span className={styles.label}>{button}<span className={barStyles['done-more']}>{buttonMore}</span></span>
    </button>
  );
}
