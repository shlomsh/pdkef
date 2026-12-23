/**
 * PDK-179: Fix it, worked out from the check of the copy: a box over each word on its page, in the person's own cover
 * for that phrase, and each place taken out. Pure; the hook does it (useRedactDetails.ts).
 */
import type { CheckOutcome } from './check/runCheck.ts';
import { deleteRepeats, fixPlan, markOwners, notSkipped, openOn } from './checkHold.ts';
import type { FindMatch } from './find/types.ts';
import { styleElsewhere, type CoverStyle } from './lastCover.ts';
import { isCover, type RedactElement } from './redactElements.ts';

export function planFix<P extends { id: string; pageIndex: number; kind: string; preview?: string }>({ outcome, detailsSurvived, elements, skipped, file, deletedIds }: {
  outcome: CheckOutcome;
  detailsSurvived: number;
  elements: readonly RedactElement[];
  /** The places the person left as they are. */
  skipped: readonly string[];
  /** Every piece of the file, and which of them are deleted. */
  file: readonly P[];
  deletedIds: ReadonlySet<string>;
}) {
  const plan = fixPlan(outcome, detailsSurvived);
  const owners = markOwners(outcome.context.original, elements.filter(isCover));
  // A Delete repeat is deleted the same way where the file stores it as its own piece; the rest is pointed at.
  const { pieces, pointAt, boxed } = deleteRepeats(plan.cover, file, deletedIds);
  const styles = new Map<FindMatch, CoverStyle | undefined>();
  for (const { term, pageIndex } of boxed) {
    const owner = owners.get(term.label);
    const style = owner && styleElsewhere(owner);
    for (const match of notSkipped(openOn(outcome.context, term, pageIndex), skipped)) styles.set(match, style);
  }
  const matches = [...styles.keys()];
  return {
    matches, styleOf: (match: FindMatch) => styles.get(match), places: plan.places, pieces, pointAt,
    /** Part of what was found is something no box, removal or deletion answers (a box not solid, a page of the wrong shape, a detail left). */
    otherGaps: !plan.complete || matches.length < boxed.length,
  };
}
