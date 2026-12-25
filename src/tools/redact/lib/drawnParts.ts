/**
 * PDK-214: a Delete replaces a form with an edited copy, or stops drawing a picture. What it replaced can
 * still be named by a list the page shares with others, by the page tree or by the accessibility tree, and
 * a save writes whatever is named. So what stays is decided by what the file draws, not by what it lists.
 */
import { PDFArray, PDFDict, PDFName, PDFNull, PDFRef, PDFStream, type PDFContext, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { NAMED_CATEGORIES, categoryDict, isPageNode, keepsName, ownContents, pageContentStreams, usedNames } from '#editor/adapters/pdf/resourceNames.ts';

const N = PDFName.of;

/** The ref tag of each object an edit replaced, with its edited copies by the ref tag of the page each was made for. */
export type Replaced = Map<string, Map<string, PDFRef>>;

/** Not followed when looking for what is drawn: up to the field or page, and from a link into the accessibility tree. */
const NOT_DRAWN = new Set([N('Parent'), N('SD')]);

/**
 * The tag of every object the pages and their annotations draw, or draw with. Content that cannot be read counts as
 * drawing all it lists. A hidden template page does not count: nobody sees what it would draw.
 */
function drawnTags(doc: PDFDocument): Set<string> {
  const { context } = doc;
  const drawn = new Set<string>();
  const seen = new Set<PDFObject>();
  const stack: PDFObject[] = [];

  const draw = (contents: PDFStream[], list: PDFObject | undefined) => {
    const resources = list === undefined ? undefined : context.lookup(list);
    if (!(resources instanceof PDFDict)) return;
    const used = usedNames(context, contents, resources);
    for (const category of NAMED_CATEGORIES) {
      for (const [key, entry] of categoryDict(context, resources, category)?.entries() ?? []) {
        if (used === null || keepsName(used, category, key.decodeText())) stack.push(entry);
      }
    }
  };

  for (const { node } of doc.getPages()) {
    draw(pageContentStreams(context, node), node.Resources());
    for (const key of ['Contents', 'Annots']) {
      const entry = node.get(N(key));
      if (entry) stack.push(entry);
    }
  }
  while (stack.length > 0) {
    const value = stack.pop()!;
    if (value instanceof PDFRef) drawn.add(value.tag);
    const obj = context.lookup(value);
    if (obj === undefined || seen.has(obj) || isPageNode(obj)) continue;
    seen.add(obj);
    if (obj instanceof PDFArray) for (const entry of obj.asArray()) stack.push(entry);
    const dict = obj instanceof PDFStream ? obj.dict : obj;
    if (!(dict instanceof PDFDict)) continue;
    const contents = ownContents(context, obj as PDFStream | PDFDict);
    if (contents) draw(contents, dict.get(N('Resources')));
    for (const [key, entry] of dict.entries()) if (!NOT_DRAWN.has(key) && !(contents && key === N('Resources'))) stack.push(entry);
  }
  return drawn;
}

/** Every dictionary and array of the file, those inside others too. */
function* containers(context: PDFContext): Generator<PDFDict | PDFArray> {
  const stack: PDFObject[] = context.enumerateIndirectObjects().map(([, obj]) => obj);
  while (stack.length > 0) {
    const obj = stack.pop();
    const holder = obj instanceof PDFStream ? obj.dict : obj;
    if (!(holder instanceof PDFDict || holder instanceof PDFArray)) continue;
    for (const entry of holder instanceof PDFDict ? holder.values() : holder.asArray()) stack.push(entry);
    yield holder;
  }
}

/**
 * An element of the accessibility tree names a form together with the page that draws it, on the mark or on the
 * element itself: it follows that page's edited copy.
 */
function followCopies(context: PDFContext, replaced: Replaced): void {
  for (const element of containers(context)) {
    const kids = element instanceof PDFDict ? context.lookup(element.get(N('K'))) : undefined;
    for (const kid of kids instanceof PDFArray ? kids.asArray() : [kids]) {
      const mark = context.lookup(kid);
      if (!(mark instanceof PDFDict)) continue;
      const page = mark.get(N('Pg')) ?? (element as PDFDict).get(N('Pg'));
      for (const key of [N('Stm'), N('Obj')]) {
        const named = mark.get(key);
        const copy = named instanceof PDFRef && page instanceof PDFRef ? replaced.get(named.tag)?.get(page.tag) : undefined;
        if (copy) mark.set(key, copy);
      }
    }
  }
}

/**
 * Removes from the file each of `replaced` that nothing draws any more, with everything that names it.
 * Says whether anything went. Reads the pages' content only when one of `replaced` is still in the file.
 */
export function dropUndrawn(doc: PDFDocument, replaced: Replaced): boolean {
  const { context } = doc;
  const left = context.enumerateIndirectObjects().map(([ref]) => ref).filter((ref) => replaced.has(ref.tag));
  if (left.length === 0) return false;
  followCopies(context, replaced);
  const drawn = drawnTags(doc);
  const undrawn = left.filter((ref) => !drawn.has(ref.tag));
  if (undrawn.length === 0) return false;
  for (const ref of undrawn) context.delete(ref);
  const gone = new Set(undrawn.map((ref) => ref.tag));
  const isGone = (entry: PDFObject) => entry instanceof PDFRef && gone.has(entry.tag);
  for (const holder of containers(context)) {
    if (holder instanceof PDFDict) holder.entries().forEach(([key, entry]) => { if (isGone(entry)) holder.delete(key); });
    else holder.asArray().forEach((entry, i) => { if (isGone(entry)) holder.set(i, PDFNull); }); // a list keeps its places
  }
  return true;
}
