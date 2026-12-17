import { FilePlus, Trash2 } from 'lucide-preact';
import SortMenu from '#shell/SortMenu.tsx';
import HistoryButtons from '#shell/HistoryButtons.tsx';
import railStyles from './MergeRail.module.css';
import docStyles from './MergeDocument.module.css';
import type { SortMode } from '../lib/mergeModel.ts';
import type { MergeMessages } from '../messages';
import type { ShellMessages } from '#shell/shellMessages.ts';

export interface SortOption {
  value: SortMode;
  label: string;
}

interface MergePhoneControlsProps {
  fileCount: number;
  rearranged: boolean;
  sortMode: SortMode;
  sortOptions: SortOption[];
  onSortChange: (value: string) => void;
  onResetOrder: () => void;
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
   rows: as their last chip it scrolled out of sight with many files. Sort stays
   visible after a page-level rearrangement: sorting files regroups the
   plan, while Reset order explicitly restores it. */
export default function MergePhoneControls({
  fileCount, rearranged, sortMode, sortOptions, onSortChange, onResetOrder, canUndo, canRedo, onUndo, onRedo, history = true, onClear, onAdd, t, sm,
}: MergePhoneControlsProps) {
  return (
    <div class={docStyles['tool-row']} data-merge-file-controls>
      {fileCount >= 2 ? (
        <SortMenu label={t.sortFilesLabel} ariaLabel={t.sortLabel} value={sortMode} options={sortOptions} onChange={onSortChange} hideLabel />
      ) : <span aria-hidden="true" />}
      {history && <HistoryButtons canUndo={canUndo} canRedo={canRedo} onUndo={onUndo} onRedo={onRedo} labels={t} icons />}
      <button type="button" class={docStyles['tool-add']} aria-label={sm.addLabel} onClick={onAdd}><FilePlus size={18} aria-hidden="true" /></button>
      <button type="button" class={docStyles['tool-clear']} aria-label={sm.clearLabel} onClick={onClear}><Trash2 size={16} aria-hidden="true" /><span class={docStyles['tool-clear-word']}>{t.clearShort}</span></button>
      {fileCount >= 2 && rearranged && (
        <div class={railStyles['rearranged-note']} data-rearranged-note role="status">
          <span>{t.pagesRearranged}</span>
          <button type="button" class={railStyles['reset-order']} onClick={onResetOrder}>
            {t.resetOrder}
          </button>
        </div>
      )}
    </div>
  );
}
