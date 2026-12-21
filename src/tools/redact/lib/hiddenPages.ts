import { PDFArray, PDFDict, PDFName, PDFRef, PDFStream, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';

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

/**
 * Replaces, inside `value`'s dictionaries and arrays and without following
 * references, each reference named in `replacements` by its replacement, or
 * takes it out (the entry or array item) when the replacement is null.
 */
export function replaceRefs(value: PDFObject, replacements: Map<string, PDFRef | null>): void {
  const swap = (item: PDFObject | undefined) => (item instanceof PDFRef ? replacements.get(item.tag) : undefined);
  if (value instanceof PDFStream) replaceRefs(value.dict, replacements);
  else if (value instanceof PDFDict) {
    for (const [key, entry] of value.entries()) {
      const next = swap(entry);
      if (next === null) value.delete(key);
      else if (next) value.set(key, next);
      else replaceRefs(entry, replacements);
    }
  } else if (value instanceof PDFArray) {
    for (let i = value.size() - 1; i >= 0; i -= 1) {
      const next = swap(value.get(i));
      if (next === null) value.remove(i);
      else if (next) value.set(i, next);
      else replaceRefs(value.get(i), replacements);
    }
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

  const pageOfStream = new Map<string, PDFRef>();
  for (const page of shown) for (const tag of contentTags(doc, page.node)) if (!pageOfStream.has(tag)) pageOfStream.set(tag, page.ref);
  const replacements = new Map<string, PDFRef | null>();
  for (const [ref, page] of hidden) {
    const match = contentTags(doc, page).map((tag) => pageOfStream.get(tag)).find((found) => found !== undefined);
    replacements.set(ref.tag, match ?? null);
  }
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) if (!replacements.has(ref.tag)) replaceRefs(obj, replacements);
  return hidden.length;
}
