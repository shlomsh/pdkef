/**
 * PDK-180: the form a saved file carries. A field belongs in it only while a
 * page the file shows lists a widget of it: the export keeps those fields and
 * prunes the rest (`keptPages.ts`), and the saved-file check flags the others
 * (`check/savedStructure.ts`). One rule, read the same way on both sides, so a
 * form Redact carried never holds a download.
 *
 * The form's default resources (/DR) are what its fields' /DA strings name,
 * read with the content reader the page resources use (`resourceNames.ts`).
 *
 * Pure over pdf-lib objects, apart from `pruneUnshownFields`, which edits the
 * export's own copies.
 */
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRef, PDFString, type PDFContext, type PDFObject } from '@cantoo/pdf-lib';
import { contentNames, type UsedNames } from './resourceNames.ts';

const N = PDFName.of;
/** Deeper than real field trees go; a cycle stops sooner, at the first node seen twice. */
const MAX_DEPTH = 64;

/** The form entries Redact carries. /XFA holds every page's values, /CO names every page's calculated fields. */
export const CARRIED_FORM_KEYS = ['DA', 'Q', 'NeedAppearances'] as const;

/** The tags of the annotations each page dictionary lists. */
export function listedAnnotations(context: PDFContext, pages: readonly PDFDict[]): Set<string> {
  const tags = new Set<string>();
  for (const page of pages) {
    const annots = context.lookup(page.get(N('Annots')));
    if (!(annots instanceof PDFArray)) continue;
    for (const item of annots.asArray()) if (item instanceof PDFRef) tags.add(item.tag);
  }
  return tags;
}

/**
 * Every field node reached from `roots` through /Kids, and whether it, or a
 * widget under it, is one of the `listed` annotations.
 */
export function readFieldTree(context: PDFContext, roots: readonly PDFObject[], listed: ReadonlySet<string>): Map<PDFDict, boolean> {
  const shown = new Map<PDFDict, boolean>();
  const visit = (value: PDFObject, depth: number): boolean => {
    const node = context.lookup(value);
    if (!(node instanceof PDFDict)) return false;
    const known = shown.get(node);
    if (known !== undefined) return known;
    shown.set(node, false);
    let found = value instanceof PDFRef && listed.has(value.tag);
    const kids = context.lookup(node.get(N('Kids')));
    if (kids instanceof PDFArray && depth < MAX_DEPTH) {
      for (const kid of kids.asArray()) if (visit(kid, depth + 1)) found = true;
    }
    shown.set(node, found);
    return found;
  };
  for (const root of roots) visit(root, 0);
  return shown;
}

/**
 * Takes each node with no listed widget at or under it out of its parent's /Kids
 * and returns the roots that stay. Edits `context`'s objects: the export's own copies.
 */
export function pruneUnshownFields(context: PDFContext, roots: readonly PDFRef[], listed: ReadonlySet<string>): PDFRef[] {
  const shown = readFieldTree(context, roots, listed);
  const isShown = (value: PDFObject) => {
    const node = context.lookup(value);
    return node instanceof PDFDict && shown.get(node) === true;
  };
  for (const [node, kept] of shown) {
    const kids = context.lookup(node.get(N('Kids')));
    if (!kept || !(kids instanceof PDFArray)) continue;
    const staying = kids.asArray().filter(isShown);
    if (staying.length !== kids.size()) node.set(N('Kids'), context.obj(staying));
  }
  return roots.filter(isShown);
}

/** The resource names the form's default appearance and its fields' /DA strings draw from /DR. */
export function formDrawnNames(context: PDFContext, form: PDFDict, nodes: Iterable<PDFDict>): UsedNames {
  const used: UsedNames = new Map();
  for (const holder of [form, ...nodes]) {
    const da = context.lookup(holder.get(N('DA')));
    if (da instanceof PDFString || da instanceof PDFHexString) contentNames(da.asBytes(), used);
  }
  return used;
}
