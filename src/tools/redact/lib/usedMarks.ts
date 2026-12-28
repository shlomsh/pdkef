import type { MarkKind } from '#lib/telemetry/usageEventSchema.ts';
import { isCover, isStroke, type RedactElement } from './redactElements.ts';

export const MARK_WAYS = ['box', 'brush'] as const;
export type MarkWay = (typeof MARK_WAYS)[number];

type UsedKind = Exclude<MarkKind, 'mixed'>;

/** The tool each kind of mark is from. */
export const KIND_OF: Record<RedactElement['type'], UsedKind> = {
  blackout: 'blackout', blur: 'blur', blurStroke: 'blur', whiteout: 'whiteout', whiteoutStroke: 'whiteout', delete: 'delete',
};

/** One tool and way of using it: drawn as a box or painted with the brush. What Delete removes is picked, neither of the two. */
export interface Used {
  kind: UsedKind;
  way?: MarkWay;
  repeated: boolean;
}

/** The tools these marks are from and the way each was used, and which have a mark repeated on other pages (its copies carry the first one's id). Pure. */
export function usedMarks(elements: readonly RedactElement[]): Used[] {
  const used = new Map<string, Used>();
  for (const element of elements) {
    const kind = KIND_OF[element.type];
    const way = isCover(element) ? (isStroke(element) ? 'brush' : 'box') : undefined;
    const repeated = 'repeatGroupId' in element && !!element.repeatGroupId && element.repeatGroupId !== element.id;
    const key = `${kind} ${way}`;
    used.set(key, { kind, ...(way ? { way } : {}), repeated: repeated || used.get(key)?.repeated === true });
  }
  return [...used.values()];
}

/** How many times something was placed: a mark repeated on every page is one, and so is all that one Find covered. Pure. */
export function placedCount(elements: readonly RedactElement[]): number {
  return new Set(elements.map((element) => (element.type === 'delete' ? undefined : element.findSetId || element.repeatGroupId) || element.id)).size;
}
