/** What the next cover looks like when it is not drawn by hand: the note's other places (PDK-227) and Find's matches. Pure. */
import type { BlurStrength } from '#editor/model/blurStrength.ts';
import { coverStyleOf, type CoverStyle } from './checkHold.ts';
import { isCover, type RedactCoverElement, type RedactElement } from './redactElements.ts';

/**
 * The look of the box, or of the brush stroke, that was drawn: always as a box. A stroke's round ends either show some
 * of the last letter or hide some of the next word. A Whiteout that follows its page takes each other page's colour, not
 * the first one's (unreadColour.ts).
 */
export function styleElsewhere(mark: RedactCoverElement): CoverStyle | undefined {
  const style = coverStyleOf(mark);
  return style?.type === 'whiteout' && style.colorMode === 'auto' ? { type: 'whiteout', colorMode: 'auto' } : style ?? undefined;
}

/** The kind of cover picked in the Find bar, and what was there then: a cover made since is the newer choice. */
export interface PickedCover { type: CoverStyle['type']; before: ReadonlySet<string> }

export const pickCover = (type: CoverStyle['type'], elements: readonly RedactElement[]): PickedCover => ({ type, before: new Set(elements.map(({ id }) => id)) });

const lastCover = (elements: readonly RedactElement[]) => elements.filter(isCover).at(-1);

/** What Find covers with: the kind used last, drawn or picked. */
export function coverInUse(elements: readonly RedactElement[], picked: PickedCover | null): CoverStyle['type'] {
  const last = lastCover(elements);
  if (picked && (!last || picked.before.has(last.id))) return picked.type;
  return (last && coverStyleOf(last)?.type) ?? 'blackout';
}

/** Its look: a Whiteout as the last box was, colour and all, or following the page after a stroke, whose white is only the brush's own; a Blur at the strength in use. */
export function coverStyleFor(type: CoverStyle['type'], elements: readonly RedactElement[], strength: BlurStrength): CoverStyle {
  if (type === 'blur') return { type, strength };
  if (type === 'blackout') return { type, color: '#000000' };
  const last = lastCover(elements.filter((el) => el.type === 'whiteout' || el.type === 'whiteoutStroke'));
  return (last?.type === 'whiteout' && styleElsewhere(last)) || { type, colorMode: 'auto' };
}
