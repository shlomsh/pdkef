import { ArrowRight, Trash2 } from 'lucide-preact';
import styles from '#editor-ui/SignToolbar.module.css';
import { FILE_ACTIONS, useToolShell } from '#shell/ToolShell.tsx';
import type { FileButtons as Version } from '../lib/fileButtons.ts';
import { useRedactMessages, useRedactShellMessages } from '../state/redactMessagesContext.tsx';

export interface FileButtonsProps {
  version: Version;
  /** The first was pressed: the shell then opens the picker, here or after its question. */
  onReplace: () => void;
  /** The second was pressed (`useClearFile`). */
  onClear: () => void;
}

/**
 * The two that are about the whole file, apart from Undo and Redo, which are about one step (Shlomi, 2026-12-31): another file,
 * and this one gone. Never beside Download: the second empties the work. Their words are under test (`fileButtons.ts`).
 */
export default function FileButtons({ version, onReplace, onClear, disabled }: FileButtonsProps & { disabled: boolean }) {
  const { clearFile, eraseFile } = useRedactMessages().clearing;
  const shell = useRedactShellMessages();
  const { requestReplace, draftSaveState = 'idle' } = useToolShell();
  const erases = version === 'open_erase';
  // "Next file" says it all, and the open one stays in recent files: no question first, unless it could not be kept there.
  const kept = !['error', 'conflict', 'newer'].includes(draftSaveState);
  const second = erases ? eraseFile : clearFile;
  return (
    <>
      <button
        type="button" className={styles.button} data-replace data-group-start
        onClick={() => { onReplace(); requestReplace(erases && kept); }}
        title={erases ? eraseFile.nextTitle : shell.replaceTitle}
        aria-label={erases ? eraseFile.next : shell.replaceLabel}
      >
        {erases ? <ArrowRight size={17} aria-hidden="true" data-flip-rtl /> : (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <path d={FILE_ACTIONS.replace.icon} />
          </svg>
        )}
        <span className={styles.label}>{erases ? eraseFile.next : shell.replaceShort}</span>
      </button>
      <button type="button" className={styles.button} onClick={onClear} disabled={disabled} title={second.title} data-clear-file>
        <Trash2 size={17} aria-hidden="true" />
        <span className={styles.label}>{second.button}</span>
      </button>
    </>
  );
}
