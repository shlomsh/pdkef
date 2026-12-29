/**
 * PDK-176: reads the saved file's shape, not its text. A text search finds a
 * secret only where it can read; this looks at what the file is made of, so it
 * also catches a path nobody has thought of yet:
 *
 * - every page object in the file is a page a viewer shows (a link to a
 *   covered page once carried that page's original, out of the page list);
 * - each covered page draws one picture and nothing else: no text, no other
 *   drawing, no annotation, no resource beyond the picture, no page entry
 *   that could hold a copy (a thumbnail, page actions);
 * - PDK-178: when some page was saved as a picture, each kept page, and each
 *   form, appearance or Type3 font it reaches, lists in its resources only
 *   what its content draws (a dictionary shared with a covered page once
 *   carried that page's pictures along, out of sight);
 * - PDK-180: when some page was saved as a picture, the form holds only
 *   fields a kept page shows a widget of, only the default resources those
 *   fields name, and no XFA form (it holds every page's values).
 *
 * Pure over a pdf-lib document the caller opened.
 */
import { PDFArray, PDFDict, PDFName, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream, type PDFContext, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { formDrawnNames, listedAnnotations, readFieldTree } from '#editor/adapters/pdf/formFields.ts';
import { categoryDict, isPageNode, ownContents, pageContentStreams, undrawnNames, usedNames } from '#editor/adapters/pdf/resourceNames.ts';
import type { SavedStructure, UndrawnKind } from './types.ts';

const N = PDFName.of;

/** Page entries a picture page may carry: its geometry, its picture, and an empty annotation list. */
const PICTURE_PAGE_KEYS = new Set(['Type', 'Parent', 'Resources', 'MediaBox', 'CropBox', 'BleedBox', 'TrimBox', 'ArtBox', 'Rotate', 'UserUnit', 'Contents', 'Annots']);
const PICTURE_OPERATORS = new Set(['q', 'Q', 'cm', 'Do']);
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const NAME = /^\/[^\s/[\]()<>{}%]+$/;

function streamText(stream: PDFStream): string | null {
  try {
    const bytes = stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents();
    let text = '';
    for (let i = 0; i < bytes.length; i += 1) text += String.fromCharCode(bytes[i]);
    return text;
  } catch {
    // expected: a filter we cannot undo; the page is then not a plain picture page
    return null;
  }
}

/** The page's content streams joined, or null when one cannot be read. */
export function pageContent(doc: PDFDocument, contents: PDFObject | undefined): string | null {
  const value = contents === undefined ? undefined : doc.context.lookup(contents);
  const items = value instanceof PDFArray ? value.asArray().map((item) => doc.context.lookup(item)) : [value];
  const texts: string[] = [];
  for (const item of items) {
    if (!(item instanceof PDFStream)) return null;
    const text = streamText(item);
    if (text === null) return null;
    texts.push(text);
  }
  return texts.join('\n');
}

/** The one XObject name the content draws, when it draws exactly one and does nothing but place it. */
function onlyDrawnName(content: string): string | null {
  let last: string | null = null;
  let drawn: string | null = null;
  for (const token of content.split(/[\0\t\n\f\r ]+/).filter(Boolean)) {
    if (NUMBER.test(token)) continue;
    if (NAME.test(token)) {
      last = token.slice(1);
      continue;
    }
    if (!PICTURE_OPERATORS.has(token)) return null;
    if (token === 'Do') {
      if (drawn !== null || last === null) return null;
      drawn = last;
    }
  }
  return drawn;
}

const isEmpty = (doc: PDFDocument, value: PDFObject | undefined): boolean => {
  const resolved = value === undefined ? undefined : doc.context.lookup(value);
  return resolved === undefined || (resolved instanceof PDFDict && resolved.keys().length === 0) || (resolved instanceof PDFArray && resolved.size() === 0);
};

export function isPictureOnly(doc: PDFDocument, pageIndex: number): boolean {
  const { node } = doc.getPage(pageIndex);
  for (const key of node.keys()) if (!PICTURE_PAGE_KEYS.has(key.decodeText())) return false;
  if (!isEmpty(doc, node.get(N('Annots')))) return false;
  const content = pageContent(doc, node.get(N('Contents')));
  const drawn = content === null ? null : onlyDrawnName(content);
  if (drawn === null) return false;
  const resources = node.Resources();
  if (!resources) return false;
  for (const [key, value] of resources.entries()) {
    if (key === N('XObject') || key === N('ProcSet')) continue;
    if (!isEmpty(doc, value)) return false;
  }
  const xobjects = doc.context.lookup(resources.get(N('XObject')));
  if (!(xobjects instanceof PDFDict) || xobjects.keys().length !== 1) return false;
  const picture = doc.context.lookup(xobjects.get(N(drawn)));
  return picture instanceof PDFStream && picture.dict.get(N('Subtype')) === N('Image');
}

/** Each resource dictionary's keys by decoded name, built once: many entries, and many pages, ask the same one. */
type KeysByName = WeakMap<PDFDict, Map<string, PDFName>>;

function keysByName(cache: KeysByName, dict: PDFDict): Map<string, PDFName> {
  let keys = cache.get(dict);
  if (!keys) {
    keys = new Map(dict.keys().map((key) => [key.decodeText(), key]));
    cache.set(dict, keys);
  }
  return keys;
}

/** The kind of one `Category/Name` entry of `resources` that nothing draws. */
function undrawnKind(context: PDFContext, resources: PDFDict, entry: string, cache: KeysByName): UndrawnKind {
  const slash = entry.indexOf('/');
  const category = entry.slice(0, slash);
  if (category === 'Font') return 'font';
  if (category !== 'XObject') return 'other';
  const dict = categoryDict(context, resources, category);
  const key = dict && keysByName(cache, dict).get(entry.slice(slash + 1));
  const object = key ? context.lookup(dict!.get(key)) : undefined;
  const subtype = object instanceof PDFStream ? object.dict.get(N('Subtype')) : undefined;
  return subtype === N('Image') ? 'image' : subtype === N('Form') ? 'form' : 'other';
}

/** What the read of the kept pages has seen so far. */
type Walk = { seen: Set<PDFObject>; flagged: Set<PDFObject>; kinds: Set<UndrawnKind>; names: KeysByName };

/**
 * Whether `resources` list something `contents` never draws, or the contents cannot be read. What kinds are added to
 * `kinds`.
 */
function listsUndrawn(context: PDFContext, contents: PDFStream[], resources: PDFObject | undefined, { kinds, names }: Walk): boolean {
  const dict = resources === undefined ? undefined : context.lookup(resources);
  if (!(dict instanceof PDFDict)) return false;
  const used = usedNames(context, contents, dict);
  if (used === null) {
    kinds.add('unread');
    return true;
  }
  const undrawn = undrawnNames(context, dict, used);
  for (const entry of undrawn) kinds.add(undrawnKind(context, dict, entry, names));
  return undrawn.length > 0;
}

/**
 * A kept page, or anything it reaches with resources of its own, that lists a
 * resource nothing there draws. `walk` is shared across pages: what another
 * page reached was read then, and what it flagged flags this page too.
 */
function carriesUndrawn(doc: PDFDocument, pageIndex: number, walk: Walk): boolean {
  const { seen, flagged } = walk;
  const { context } = doc;
  const { node } = doc.getPage(pageIndex);
  if (listsUndrawn(context, pageContentStreams(context, node), node.Resources(), walk)) return true;
  const stack: PDFObject[] = node.entries().filter(([key]) => key !== N('Parent')).map(([, value]) => value);
  while (stack.length > 0) {
    const value = stack.pop()!;
    const obj = value instanceof PDFRef ? context.lookup(value) : value;
    if (obj !== undefined && flagged.has(obj)) return true;
    if (obj === undefined || seen.has(obj)) continue;
    seen.add(obj);
    const dict = obj instanceof PDFStream ? obj.dict : obj;
    if (dict instanceof PDFDict) {
      // Another page is read on its own.
      if (isPageNode(dict)) continue;
      const contents = ownContents(context, obj as PDFStream | PDFDict);
      if (contents && listsUndrawn(context, contents, dict.get(N('Resources')), walk)) {
        flagged.add(obj);
        return true;
      }
      for (const [key, entry] of dict.entries()) if (key !== N('Parent')) stack.push(entry);
    } else if (obj instanceof PDFArray) {
      stack.push(...obj.asArray());
    }
  }
  return false;
}

/** What the form holds that no kept page shows, as `SavedStructure.unshownFormParts` names it. */
function unshownFormParts(doc: PDFDocument, covered: ReadonlySet<number>): string[] {
  const { context } = doc;
  const form = context.lookup(doc.catalog.get(N('AcroForm')));
  if (!(form instanceof PDFDict)) return [];
  const listed = listedAnnotations(context, doc.getPages().filter((_, i) => !covered.has(i)).map((page) => page.node));
  const roots = ['Fields', 'CO'].flatMap((key) => {
    const list = context.lookup(form.get(N(key)));
    return list instanceof PDFArray ? list.asArray() : [];
  });
  const tree = readFieldTree(context, roots, listed);
  const parts: string[] = [];
  if ([...tree.values()].includes(false)) parts.push('field');
  const resources = context.lookup(form.get(N('DR')));
  if (resources instanceof PDFDict) {
    const used = formDrawnNames(context, form, [...tree].filter(([, shown]) => shown).map(([node]) => node));
    parts.push(...undrawnNames(context, resources, used).map((name) => `DR/${name}`));
  }
  if (form.has(N('XFA'))) parts.push('XFA');
  return parts.sort();
}

/**
 * @param doc the saved file
 * @param coveredPages zero-based pages the export saved as pictures; any past the end are ignored
 */
export function readSavedStructure(doc: PDFDocument, coveredPages: readonly number[]): SavedStructure {
  const shown = new Set(doc.getPages().map((page) => page.ref.tag));
  const hiddenPages = doc.context
    .enumerateIndirectObjects()
    .filter(([ref, obj]) => obj instanceof PDFDict && obj.get(N('Type')) === N('Page') && !shown.has(ref.tag)).length;
  const pageCount = doc.getPageCount();
  const covered = new Set(coveredPages.filter((pageIndex) => pageIndex >= 0 && pageIndex < pageCount));
  const notOnlyPicture = [...covered].filter((pageIndex) => !isPictureOnly(doc, pageIndex)).sort((a, b) => a - b);
  const walk: Walk = { seen: new Set(), flagged: new Set(), kinds: new Set(), names: new WeakMap() };
  const undrawnParts = covered.size === 0 ? [] : doc.getPages().map((_, i) => i).filter((i) => !covered.has(i) && carriesUndrawn(doc, i, walk));
  const formParts = covered.size === 0 ? [] : unshownFormParts(doc, covered);
  const undrawnKinds = walk.kinds.size > 0 ? { undrawnKinds: [...walk.kinds].sort() } : {};
  return { hiddenPages, notOnlyPicture, undrawnParts, ...undrawnKinds, unshownFormParts: formParts };
}
