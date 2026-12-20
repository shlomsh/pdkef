import { autoColorChanges } from '#editor-ui/whiteout/pageColor.ts';
import type { PercentBox } from '#editor-ui/whiteout/pageColor.ts';
import type { RedactElement } from './redactElements.ts';

/**
 * PDK-165: a whiteout that follows its page takes its colour from the drawn page. Placed on a page that is not drawn yet
 * (a repeated box, say) it has no colour until that page is drawn, on screen or for the download, whichever comes first.
 */
type BoxElement = Exclude<RedactElement, { type: 'delete' }>;
type UnreadWhiteout = Extract<RedactElement, { type: 'whiteout' }>;

/** Told the colours the download read off its own pages, by element id, so the screen and the check show what was saved. */
export type OnColours = (colours: ReadonlyMap<string, string>) => void;

export function hasUnreadColour(element: RedactElement): element is UnreadWhiteout {
  return element.type === 'whiteout' && element.colorMode === 'auto' && element.color === undefined;
}

/** Reads a page's colour around a box: undefined while the page is not drawn, null when a drawn page gives none. */
type SamplePage = (pageIndex: number, box: PercentBox) => string | null | undefined;

/** The colour an edit brings with it: the page's, or none while the page is not drawn. */
export function pageColourChanges<T extends BoxElement>(
  element: T,
  changes: Partial<T>,
  sample: SamplePage,
): Partial<T> {
  let unread = false;
  const read = autoColorChanges(element, changes, (pageIndex, box) => {
    const color = sample(pageIndex, box);
    unread = color === undefined;
    return color ?? null;
  });
  return unread && element.type === 'whiteout' ? { color: undefined } as Partial<T> : read;
}

/** The colours of every unread box `sample` can read, by element id. */
export function readColours(elements: readonly RedactElement[], sample: (element: UnreadWhiteout) => string | null | undefined): Map<string, string> {
  const colours = new Map<string, string>();
  for (const element of elements) {
    if (!hasUnreadColour(element)) continue;
    const color = sample(element);
    if (color) colours.set(element.id, color);
  }
  return colours;
}
