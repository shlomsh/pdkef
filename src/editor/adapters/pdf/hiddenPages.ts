import { PDFArray, PDFDict, PDFName, PDFNull, PDFRef, PDFStream, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';

// PDK-176: a page object outside the page list is a page no viewer shows, but
// its content is in the file. Files that went through pdf-lib's copyPages
// (Merge, Split, Edit Pages) carry them: a widget's /P, or a link, made the
// copier copy the page a second time. The Delete path keeps the file's own
// structure, so after a delete such a copy still held the page's old content,
// deleted words included. Here every reference to a hidden copy is pointed at
// the page it copies (the shown page it shares a content stream with), or
// taken out when it copies none; nothing reaches it after, and the next
// `dropUnreachable` drops it.

const N = PDFName.of;

/** Tags of the streams a page's /Contents names (one ref, an array of refs, or a ref to that array). */
function contentTags(doc: PDFDocument, page: PDFDict): string[] {
  const value = page.get(N('Contents'));
  if (value instanceof PDFRef) {
    const target = doc.context.lookup(value);
    if (target instanceof PDFArray) return target.asArray().filter((item): item is PDFRef => item instanceof PDFRef).map((ref) => ref.tag);
    return [value.tag];
  }
  if (value instanceof PDFArray) return value.asArray().filter((item): item is PDFRef => item instanceof PDFRef).map((ref) => ref.tag);
  return [];
}

const FITS = new Set(['XYZ', 'Fit', 'FitH', 'FitV', 'FitR', 'FitB', 'FitBH', 'FitBV'].map((name) => N(name)));

/** A destination: a page, then how to show it. Without its page it means nothing, so it goes whole. */
export const isDestination = (array: PDFArray): boolean => array.size() >= 2 && array.get(0) instanceof PDFRef && FITS.has(array.get(1) as PDFName);

/** A GoTo action. One whose destination was just taken out means nothing, so it goes too. */
export const isGoTo = (dict: PDFDict): boolean => dict.get(N('S')) === N('GoTo');

/**
 * Replaces, inside `value`'s dictionaries and arrays and without following
 * references, each reference named in `replacements` by its replacement, or
 * takes it out (the entry or array item) when the replacement is null. A
 * destination that loses its page, or a GoTo action that loses its /D, is
 * taken out whole; in an array it becomes null, so a name tree's name and
 * value pairs stay aligned.
 *
 * @returns true when `value` itself is such a destination or action, for the
 * caller to take out
 */
function replaceRefs(value: PDFObject, replacements: Map<string, PDFRef | null>): boolean {
  const swap = (item: PDFObject | undefined) => (item instanceof PDFRef ? replacements.get(item.tag) : undefined);
  if (value instanceof PDFStream) replaceRefs(value.dict, replacements);
  else if (value instanceof PDFDict) {
    let lostDestination = false;
    for (const [key, entry] of value.entries()) {
      const next = swap(entry);
      if (next === null || (next === undefined && replaceRefs(entry, replacements))) {
        value.delete(key);
        lostDestination ||= key === N('D');
      } else if (next) value.set(key, next);
    }
    return lostDestination && isGoTo(value);
  } else if (value instanceof PDFArray) {
    const destination = isDestination(value);
    for (let i = value.size() - 1; i >= 0; i -= 1) {
      const next = swap(value.get(i));
      if (next === null && destination && i === 0) return true;
      if (next === null) value.remove(i);
      else if (next) value.set(i, next);
      else if (replaceRefs(value.get(i), replacements)) value.set(i, PDFNull);
    }
  }
  return false;
}

/**
 * Runs `replaceRefs` over every indirect object but those being replaced. One
 * that is itself a destination or action left with nothing to point at
 * becomes the null object, so whatever holds it (a /Dest, a name tree's
 * value) reads as no destination and needs no change.
 */
export function replaceRefsEverywhere(doc: PDFDocument, replacements: Map<string, PDFRef | null>): void {
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!replacements.has(ref.tag) && replaceRefs(obj, replacements)) doc.context.assign(ref, PDFNull);
  }
}

/**
 * Points every reference to a hidden page at the shown page it copies, or
 * takes it out. Call before anything rewrites a page's /Contents, since a copy
 * is matched to its page by the content streams they share.
 *
 * @returns how many hidden pages were found
 */
export function dropHiddenPages(doc: PDFDocument): number {
  const shown = doc.getPages();
  const shownTags = new Set(shown.map((page) => page.ref.tag));
  const hidden = doc.context
    .enumerateIndirectObjects()
    .filter(([ref, obj]) => obj instanceof PDFDict && obj.get(N('Type')) === N('Page') && !shownTags.has(ref.tag)) as Array<[PDFRef, PDFDict]>;
  if (hidden.length === 0) return 0;

  const pagesOfStream = new Map<string, PDFRef[]>();
  for (const page of shown) {
    for (const tag of contentTags(doc, page.node)) pagesOfStream.set(tag, [...(pagesOfStream.get(tag) ?? []), page.ref]);
  }
  const replacements = new Map<string, PDFRef | null>();
  for (const [ref, page] of hidden) {
    // The shown page sharing the most of its streams: pages may share a header stream.
    const shared = new Map<PDFRef, number>();
    for (const tag of contentTags(doc, page)) for (const owner of pagesOfStream.get(tag) ?? []) shared.set(owner, (shared.get(owner) ?? 0) + 1);
    let match: PDFRef | null = null;
    let most = 0;
    for (const [owner, count] of shared) if (count > most) [match, most] = [owner, count];
    replacements.set(ref.tag, match);
  }
  replaceRefsEverywhere(doc, replacements);
  return hidden.length;
}
