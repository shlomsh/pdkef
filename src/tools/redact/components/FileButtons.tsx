import { ArrowRight, Trash2 } from 'lucide-preact';
import styles from '#editor-ui/SignToolbar.module.css';
import { useToolShell } from '#shell/ToolShell.tsx';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';

export interface FileButtonsProps {
  /** Next file was pressed: the shell then opens the picker, here or after its question. */
  onNext: () => void;
  /** Erase file was pressed (`useClearFile`). */
  onErase: () => void;
}

/**
 * The two that are about the whole file, apart from Undo and Redo, which are about one step (Shlomi, 2026-12-31): the next
 * file, and this one gone. Everyone gets both (Shlomi, 2027-01-01): who only wants to move on has a button that says so, so
 * who erases means to. Never beside Download: the second empties the work.
 */
export default function FileButtons({ onNext, onErase, disabled }: FileButtonsProps & { disabled: boolean }) {
  const { eraseFile: t } = useRedactMessages().clearing;
  const { requestReplace, draftSaveState = 'idle' } = useToolShell();
  // The open file stays in recent files: no question first, unless it could not be kept there.
  const kept = !['error', 'conflict', 'newer'].includes(draftSaveState);
  return (
    <>
      <button type="button" className={styles.button} data-replace data-group-start onClick={() => { onNext(); requestReplace(kept); }} title={t.nextTitle}>
        <ArrowRight size={17} aria-hidden="true" data-flip-rtl />
        <span className={styles.label}>{t.next}</span>
      </button>
      <button type="button" className={styles.button} onClick={onErase} disabled={disabled} title={t.title} data-clear-file>
        <Trash2 size={17} aria-hidden="true" />
        <span className={styles.label}>{t.button}</span>
      </button>
    </>
  );
}
