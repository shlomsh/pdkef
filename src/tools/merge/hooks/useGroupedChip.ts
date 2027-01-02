import { useCallback, useState } from 'preact/hooks';
import { useUndoWindow } from '#shell/useUndoWindow.ts';
import type { PlanEntry } from '#lib/pages/pagePlan.ts';
import type { Model } from '../lib/mergeModel.ts';
import { isInListOrder } from '../lib/mergePlan.ts';

/** Pages of different files stand between each other, or the files' pages are not in the list's order. */
export const isMixed = ({ entries, plan }: Pick<Model, 'entries' | 'plan'>) => !isInListOrder(plan, entries.map((e) => e.id));

/**
 * The chip after a step that put mixed pages back by file (a sort, a whole-file
 * move, "Group pages by file"): an order made by hand page by page is never
 * lost without a word. It stands for that step alone, so it goes with the
 * Undo window or as soon as the plan is another one.
 */
export function useGroupedChip(plan: PlanEntry[]) {
  const [groupedPlan, setGroupedPlan] = useState<PlanEntry[] | null>(null);
  const undoWindow = useUndoWindow(() => setGroupedPlan(null));
  const onRegrouped = useCallback((before: Model, after: Model) => {
    if (!isMixed(before)) return;
    setGroupedPlan(after.plan);
    undoWindow.start();
  }, [undoWindow]);
  return { showGroupedChip: groupedPlan !== null && groupedPlan === plan, onRegrouped };
}
