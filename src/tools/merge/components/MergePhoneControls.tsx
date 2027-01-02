import { FilePlus, Trash2 } from 'lucide-preact';
import SortMenu from '#shell/SortMenu.tsx';
import HistoryButtons from '#shell/HistoryButtons.tsx';
import docStyles from './MergeDocument.module.css';
import type { OrderMenu } from '../lib/mergeView.ts';
import type { MergeMessages } from '../messages';
import type { ShellMessages } from '#shell/shellMessages.ts';

interface MergePhoneControlsProps {
  /** The order menu; null while there is one file and nothing to order. */
  order: OrderMenu | null;
  onOrderChange: (value: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** No Undo or Redo while a locked file stands in for the document. */
  history?: boolean;
  onClear: () => void;
  onAdd: () => void;
  t: MergeMessages;
  sm: ShellMessages;
}

/* The phone tool row (Shlomi, 2026-12-17): Sort, then Undo and Redo as
   arrows, Add files, then Clear all quietly at the end. Add left the chip
   rows: as their last chip it scrolled out of sight with many files. Once pages
   are mixed across files the order menu says so and offers to group them. */
export default function MergePhoneControls({
  order, onOrderChange, canUndo, canRedo, onUndo, onRedo, history = true, onClear, onAdd, t, sm,
}: MergePhoneControlsProps) {
  return (
    <div class={docStyles['tool-row']} data-merge-file-controls>
      {order ? (
        <SortMenu label={t.sortFilesLabel} ariaLabel={t.sortLabel} {...order} onChange={onOrderChange} hideLabel />
      ) : <span aria-hidden="true" />}
      {history && <HistoryButtons canUndo={canUndo} canRedo={canRedo} onUndo={onUndo} onRedo={onRedo} labels={t} icons />}
      <button type="button" class={docStyles['tool-add']} aria-label={sm.addLabel} onClick={onAdd}><FilePlus size={18} aria-hidden="true" /></button>
      <button type="button" class={docStyles['tool-clear']} aria-label={sm.clearLabel} onClick={onClear}><Trash2 size={16} aria-hidden="true" /><span class={docStyles['tool-clear-word']}>{t.clearShort}</span></button>
    </div>
  );
}
