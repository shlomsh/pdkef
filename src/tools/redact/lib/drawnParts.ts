/**
 * PDK-214: a Delete replaces a form with an edited copy, or stops drawing a picture. What it replaced can
 * still be named by a list the page shares with others, by the page tree or by the accessibility tree, and
 * a save writes whatever is named. So what stays is decided by what the file draws, not by what it lists.
 */
import { PDFArray, PDFDict, PDFName, PDFRef, PDFStream, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { NAMED_CATEGORIES, categoryDict, isPageNode, keepsName, ownContents, pageContentStreams, usedNames } from './resourceNames.ts';

const N = PDFName.of;

/** The tag of every object the pages and their annotations draw, or draw with. Content that cannot be read counts as drawing all it lists. */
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
    if (obj instanceof PDFArray) stack.push(...obj.asArray());
    const dict = obj instanceof PDFStream ? obj.dict : obj;
    if (!(dict instanceof PDFDict)) continue;
    const contents = ownContents(context, obj as PDFStream | PDFDict);
    if (contents) draw(contents, dict.get(N('Resources')));
    for (const [key, entry] of dict.entries()) if (key !== N('Parent') && !(contents && key === N('Resources'))) stack.push(entry);
  }
  return drawn;
}

/**
 * Removes from the file each of `replaced` that nothing draws any more, with every dictionary entry that names it.
 * Says whether anything went. Reads the pages' content only when one of `replaced` is still in the file.
 */
export function dropUndrawn(doc: PDFDocument, replaced: ReadonlySet<string>): boolean {
  const { context } = doc;
  const left = context.enumerateIndirectObjects().map(([ref]) => ref.tag).filter((tag) => replaced.has(tag));
  if (left.length === 0) return false;
  const drawn = drawnTags(doc);
  const gone = new Set(left.filter((tag) => !drawn.has(tag)));
  if (gone.size === 0) return false;
  const stack: PDFObject[] = [];
  for (const [ref, obj] of context.enumerateIndirectObjects()) {
    if (gone.has(ref.tag)) context.delete(ref);
    else stack.push(obj);
  }
  while (stack.length > 0) {
    const obj = stack.pop();
    const dict = obj instanceof PDFStream ? obj.dict : obj;
    if (obj instanceof PDFArray) stack.push(...obj.asArray());
    if (!(dict instanceof PDFDict)) continue;
    for (const [key, entry] of dict.entries()) {
      if (entry instanceof PDFRef && gone.has(entry.tag)) dict.delete(key);
      else stack.push(entry);
    }
  }
  return true;
}
