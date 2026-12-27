import type { MarkKind } from '#lib/telemetry/usageEventSchema.ts';
import type { RedactElement } from './redactElements.ts';

type UsedKind = Exclude<MarkKind, 'mixed'>;

/** The tool each kind of mark is from. */
export const KIND_OF: Record<RedactElement['type'], UsedKind> = {
  blackout: 'blackout', blur: 'blur', blurStroke: 'blur', whiteout: 'whiteout', whiteoutStroke: 'whiteout', delete: 'delete',
};

/** The tools these marks are from, and which of them have a mark repeated on other pages (its copies carry the first one's id). Pure. */
export function usedKinds(elements: readonly RedactElement[]): Map<UsedKind, { repeated: boolean }> {
  const used = new Map<UsedKind, { repeated: boolean }>();
  for (const element of elements) {
    const kind = KIND_OF[element.type];
    const repeated = 'repeatGroupId' in element && !!element.repeatGroupId && element.repeatGroupId !== element.id;
    used.set(kind, { repeated: repeated || used.get(kind)?.repeated === true });
  }
  return used;
}

/** How many times something was placed: a mark repeated on every page is one, and so is all that one Find covered. Pure. */
export function placedCount(elements: readonly RedactElement[]): number {
  return new Set(elements.map((element) => (element.type === 'delete' ? undefined : element.findSetId || element.repeatGroupId) || element.id)).size;
}
