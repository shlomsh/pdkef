import { useCallback } from 'preact/hooks';
import { reportEdit } from '#lib/telemetry/productAnalytics.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { moveEntry } from '#lib/pages/pageOrder.js';
import { formatMessage } from '#lib/text/formatMessage.ts';
import type { FileEntry, Model, SortMode } from '../lib/mergeModel.ts';
import { moveEntryTo, regroupPlan, sortFiles, withFileOrder } from '../lib/mergePlan.ts';
import { GROUP_PAGES } from '../lib/mergeView.ts';
import type { MergeMessages } from '../messages';

interface Options {
  commitModel: (update: (current: Model) => Model) => void;
  announce: (message: string) => void;
  /** A step put each file's pages together: the document before it and after. */
  onRegrouped?: (before: Model, after: Model) => void;
  t: Pick<MergeMessages, 'fileMovedTo' | 'filesReordered' | 'pagesGrouped'>;
}

/** The order the files are in: dragged, moved a place, or chosen in the order menu. Each is one undo step. */
export function useFileOrder({ commitModel, announce, onRegrouped, t }: Options) {
  // Every step that puts each file's pages together goes through here, so the
  // chip can offer an order made by hand back: `onRegrouped` gets the document
  // before and after.
  const regroup = useCallback((change: (current: Model) => Model) => {
    commitModel((current) => {
      const next = change(current);
      if (next !== current) onRegrouped?.(current, next);
      return next;
    });
    reportEdit('merge');
  }, [commitModel, onRegrouped]);

  // Reordering a file regroups the plan around the new file order (MERGE-09).
  const applyFileReorder = useCallback((oldIndex: number, newIndex: number) => {
    if (oldIndex === newIndex) return;
    regroup((current) => withFileOrder(current, moveEntryTo(current.entries, oldIndex, newIndex), 'added'));
    recordAction('reorder');
  }, [regroup]);

  const moveFileEntry = useCallback((id: number, delta: number) => {
    regroup((current) => {
      const next: FileEntry[] = moveEntry(current.entries, id, delta);
      if (next === current.entries) return current;
      const newIndex = next.findIndex((e) => e.id === id);
      const moved = next[newIndex];
      announce(formatMessage(t.fileMovedTo, { name: moved.file.name, position: newIndex + 1, total: next.length }));
      return withFileOrder(current, next, 'added');
    });
    recordAction('reorder');
  }, [regroup, announce, t.fileMovedTo]);

  /** The order menu's choice: a sort mode, or the pages back by file with the files where they are. */
  const onOrderChange = useCallback((value: string) => {
    if (value === GROUP_PAGES) {
      regroup((current) => ({ ...current, plan: regroupPlan(current.plan, current.entries.map((e) => e.id)) }));
      announce(t.pagesGrouped);
    } else {
      const mode = value as SortMode;
      regroup((current) => withFileOrder(current, sortFiles(current.entries, mode), mode));
      announce(t.filesReordered);
    }
    recordAction('sort');
  }, [regroup, announce, t.filesReordered, t.pagesGrouped]);

  return { applyFileReorder, moveFileEntry, onOrderChange };
}
