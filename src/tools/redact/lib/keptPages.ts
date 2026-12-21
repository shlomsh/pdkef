import { PDFArray, PDFDict, PDFName, PDFPage, PDFPageLeaf, PDFRef, PDFStream, type PDFContext, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';

// PDK-176: copies the pages Redact keeps into the new document. pdf-lib's
// `copyPages` follows every reference out of a page, so a link, a bead or a
// form widget aimed at a covered page brought that page's original objects
// along, text and all, out of sight but in the file. Here one copy walks
// every kept page, and a reference to a page of the source becomes a
// reference to that page in the new document: a kept page's own copy, or a
// covered page's picture. A covered page's annotations, and any page outside
// the source's page list, are left behind, and taken out of the array or
// dictionary that named them (a field's /Kids keeps its other widgets). A form
// field whose widgets were all left behind goes with them, value and all.

const N = PDFName.of;
const LEFT_BEHIND = Symbol('leftBehind');

const isPageNode = (obj: PDFObject | undefined): boolean => obj instanceof PDFDict && (obj.get(N('Type')) === N('Page') || obj.get(N('Type')) === N('Pages'));

type Copied = PDFObject | typeof LEFT_BEHIND;

/**
 * @param newDoc already holding the picture of each covered page
 * @param pictures covered source page index to its picture page
 */
export function copyKeptPages(sourceDoc: PDFDocument, newDoc: PDFDocument, pictures: Map<number, PDFPage>): void {
  const src = sourceDoc.context;
  const dest = newDoc.context;
  const sourcePages = sourceDoc.getPages();

  /** Source ref tag to the new document's ref, set before anything is copied. */
  const copied = new Map<string, PDFRef>();
  const leftBehind = new Set<string>();
  /** New-document refs handed out while their object was being copied, then left behind: taken out once every page is copied. */
  const withdrawn = new Set<string>();
  const kept: Array<{ index: number; page: PDFPage; ref: PDFRef }> = [];
  const annotTags = (page: PDFPage): string[] => {
    const list = src.lookup(page.node.get(N('Annots')));
    return list instanceof PDFArray ? list.asArray().filter((item) => item instanceof PDFRef).map((item) => (item as PDFRef).tag) : [];
  };
  // An annotation a kept page also lists stays: it shows there anyway.
  const onKeptPages = new Set(sourcePages.filter((_, i) => !pictures.has(i)).flatMap(annotTags));
  sourcePages.forEach((page, i) => {
    const picture = pictures.get(i);
    if (picture) {
      copied.set(page.ref.tag, picture.ref);
      for (const tag of annotTags(page)) if (!onKeptPages.has(tag)) leftBehind.add(tag);
    } else {
      const ref = dest.nextRef();
      copied.set(page.ref.tag, ref);
      kept.push({ index: i, page, ref });
    }
  });

  const copyRef = (ref: PDFRef): Copied => {
    if (leftBehind.has(ref.tag)) return LEFT_BEHIND;
    const known = copied.get(ref.tag);
    if (known) return known;
    const obj = src.lookup(ref);
    // A page or page tree node not in the page list: never copied.
    if (obj === undefined || isPageNode(obj)) return LEFT_BEHIND;
    const target = dest.nextRef();
    copied.set(ref.tag, target);
    const value = copy(obj);
    if (value === LEFT_BEHIND) {
      copied.delete(ref.tag);
      leftBehind.add(ref.tag);
      withdrawn.add(target.tag);
      return LEFT_BEHIND;
    }
    dest.assign(target, value);
    return target;
  };

  const size = (context: PDFContext, value: PDFObject | undefined): number => {
    const list = value === undefined ? undefined : context.lookup(value);
    return list instanceof PDFArray ? list.size() : 0;
  };

  /** `to` may start as a shallow clone of `from` (a stream's dict), so an entry left behind is deleted, not skipped. */
  const copyEntries = (from: PDFDict, to: PDFDict): void => {
    for (const [key, value] of from.entries()) {
      const next = copy(value);
      if (next === LEFT_BEHIND) to.delete(key);
      else to.set(key, next);
    }
  };

  const copy = (value: PDFObject): Copied => {
    if (value instanceof PDFRef) return copyRef(value);
    if (value instanceof PDFStream) {
      const stream = value.clone(dest);
      copyEntries(value.dict, stream.dict);
      return stream;
    }
    if (value instanceof PDFDict) {
      const dict = PDFDict.withContext(dest);
      copyEntries(value, dict);
      // A form field (it has a name or a type) whose every widget or sub-field was left behind.
      const isField = value.has(N('T')) || value.has(N('FT'));
      if (isField && size(src, value.get(N('Kids'))) > 0 && size(dest, dict.get(N('Kids'))) === 0) return LEFT_BEHIND;
      return dict;
    }
    if (value instanceof PDFArray) {
      const array = PDFArray.withContext(dest);
      for (const item of value.asArray()) {
        const next = copy(item);
        if (next !== LEFT_BEHIND) array.push(next);
      }
      return array;
    }
    return value.clone();
  };

  for (const { index, page, ref } of kept) {
    // As pdf-lib's copyPages: inherited entries move onto the page, and the
    // source's page tree stays behind.
    const node = PDFPageLeaf.fromMapWithContext(new Map(), dest);
    const source = page.node.clone();
    for (const name of PDFPageLeaf.InheritableEntries) {
      const key = N(name);
      const value = source.getInheritableAttribute(key);
      if (!source.has(key) && value !== undefined) source.set(key, value);
    }
    source.delete(N('Parent'));
    copyEntries(source, node);
    dest.assign(ref, node);
    newDoc.insertPage(index, PDFPage.of(node, ref, newDoc));
  }
  if (withdrawn.size > 0) for (const [, obj] of dest.enumerateIndirectObjects()) withdraw(obj, withdrawn);
}

/** Takes every reference in `tags` out of the arrays and dictionaries inside `value`, without following references. */
function withdraw(value: PDFObject, tags: Set<string>): void {
  const gone = (item: PDFObject | undefined) => item instanceof PDFRef && tags.has(item.tag);
  if (value instanceof PDFStream) withdraw(value.dict, tags);
  else if (value instanceof PDFDict) {
    for (const [key, entry] of value.entries()) {
      if (gone(entry)) value.delete(key);
      else withdraw(entry, tags);
    }
  } else if (value instanceof PDFArray) {
    for (let i = value.size() - 1; i >= 0; i -= 1) {
      if (gone(value.get(i))) value.remove(i);
      else withdraw(value.get(i), tags);
    }
  }
}
