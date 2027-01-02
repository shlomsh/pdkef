import { Redo2, Undo2 } from 'lucide-preact';
import styles from './HistoryButtons.module.css';

export interface HistoryButtonsMessages {
  undo: string;
  redo: string;
  undoLabel: string;
  redoLabel: string;
}

interface HistoryButtonsProps {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  labels: HistoryButtonsMessages;
  /** Arrows instead of words (Merge at every width): in Hebrew the one word for Undo also reads as Cancel. */
  icons?: boolean;
}

/* The Undo / Redo pair over useEditHistory (src/lib/history/), for a tool's
   document header. The keys are bound separately by useHistoryShortcuts. */
export default function HistoryButtons({ canUndo, canRedo, onUndo, onRedo, labels, icons = false }: HistoryButtonsProps) {
  const button = icons ? `${styles.button} ${styles.icon}` : styles.button;
  return (
    <div class={styles.group}>
      <button type="button" class={button} onClick={onUndo} disabled={!canUndo} aria-label={labels.undoLabel} data-tip={icons ? labels.undoLabel : undefined}>
        {icons ? <Undo2 size={18} aria-hidden="true" /> : labels.undo}
      </button>
      <button type="button" class={button} onClick={onRedo} disabled={!canRedo} aria-label={labels.redoLabel} data-tip={icons ? labels.redoLabel : undefined}>
        {icons ? <Redo2 size={18} aria-hidden="true" /> : labels.redo}
      </button>
    </div>
  );
}
