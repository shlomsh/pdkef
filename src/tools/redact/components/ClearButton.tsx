import { Trash2 } from 'lucide-preact';
import styles from '#editor-ui/SignToolbar.module.css';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';

/**
 * Clear, with Replace: the two that are about the whole file, apart from Undo and Redo, which are about one step (Shlomi,
 * 2026-12-31). Never beside Download: it empties the work. It asks first (`useClearFile`).
 */
export default function ClearButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  const { button, title } = useRedactMessages().clearing.clearFile;
  return (
    <button type="button" className={styles.button} onClick={onClick} disabled={disabled} title={title} data-clear-file data-group-start>
      <Trash2 size={17} aria-hidden="true" />
      <span className={styles.label}>{button}</span>
    </button>
  );
}
