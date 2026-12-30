/**
 * Diagnose and repair a PDF whose catalog lost its page list (DEBT-54).
 *
 * `PDFDocument.load` accepts such a file, then `getPageCount()` throws because the
 * catalog's /Pages does not resolve to a dictionary. When exactly one parentless
 * /Type /Pages dictionary survives, it is the document's page-tree root, and
 * repointing /Pages at it restores the document's own page order and inherited
 * attributes. Loose /Page objects are never used: their order is not recorded.
 *
 * Pure: pdf-lib is 628 KiB and lazy-loaded (pdfLib.js), so the module comes in as `lib`.
 */
import type { PageTreeRoots, PageTreeShape } from '../telemetry/maintenanceEventSchema';

type PdfLib = typeof import('@cantoo/pdf-lib');
type Doc = import('@cantoo/pdf-lib').PDFDocument;

/**
 * A catalog that lacks `/Type /Catalog` loads as a plain dictionary, so pdf-lib's catalog methods are missing and
 * `getPageCount()` and `save()` throw `this.catalog.Pages is not a function` (Compress, 2026-12-15); pdf.js opens
 * such a file. When its /Pages is a dictionary, it is the catalog: give it its /Type and register it as one.
 * True when repaired.
 */
export function repairCatalogType(doc: Doc, lib: PdfLib): boolean {
  const { PDFCatalog, PDFDict, PDFName, PDFRef } = lib;
  const found: unknown = doc.catalog;
  const root = doc.context.trailerInfo.Root;
  if (found instanceof PDFCatalog || !(found instanceof PDFDict) || !(root instanceof PDFRef)) return false;
  if (!(found.lookup(PDFName.of('Pages')) instanceof PDFDict)) return false;
  found.set(PDFName.of('Type'), PDFName.of('Catalog'));
  const catalog = PDFCatalog.fromMapWithContext(new Map(found.entries()), doc.context);
  doc.context.assign(root, catalog);
  (doc as { catalog: unknown }).catalog = catalog;
  return true;
}

/** Every indirect object that is a /Type /Pages dictionary nobody points to as a child. */
function findParentlessRoots(doc: Doc, lib: PdfLib) {
  const { PDFDict, PDFName } = lib;
  const roots: { ref: import('@cantoo/pdf-lib').PDFRef; dict: import('@cantoo/pdf-lib').PDFDict }[] = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    if (obj.get(PDFName.of('Type')) !== PDFName.of('Pages')) continue;
    if (obj.has(PDFName.of('Parent'))) continue;
    roots.push({ ref, dict: obj });
  }
  return roots;
}

function describeShape(doc: Doc, lib: PdfLib): PageTreeShape {
  const { PDFName, PDFRef } = lib;
  const entry = doc.catalog.get(PDFName.of('Pages'));
  if (entry === undefined) return 'no_pages_key';
  if (entry instanceof PDFRef && doc.context.lookup(entry) === undefined) return 'pages_ref_missing';
  return 'pages_wrong_type';
}

/** null when the catalog's /Pages is a dictionary, so there is nothing to diagnose. */
export function diagnosePageTree(doc: Doc, lib: PdfLib): { shape: PageTreeShape; roots: PageTreeRoots } | null {
  const { PDFDict, PDFName } = lib;
  if (doc.context.lookup(doc.catalog.get(PDFName.of('Pages'))) instanceof PDFDict) return null;
  const count = findParentlessRoots(doc, lib).length;
  return { shape: describeShape(doc, lib), roots: count === 0 ? 'none' : count === 1 ? 'one' : 'several' };
}

/** Repoint /Pages at the single surviving root. True when the document now has pages. */
export function repairPageTree(doc: Doc, lib: PdfLib): boolean {
  const roots = findParentlessRoots(doc, lib);
  if (roots.length !== 1 || !(roots[0].dict instanceof lib.PDFPageTree)) return false;
  doc.catalog.set(lib.PDFName.of('Pages'), roots[0].ref);
  try {
    return doc.getPageCount() >= 1;
  } catch {
    // expected: a root whose Kids are damaged still throws; that is "not repaired", not a new failure.
    return false;
  }
}

/**
 * Point every node's /Parent at the node whose /Kids lists it (DEBT-82). A /Parent that is a number, a
 * missing object or a loop makes pdf-lib throw from `page.getSize()` (it climbs /Parent for the inherited
 * MediaBox) although the pages are found fine by walking down /Kids. The root has no parent, so any /Parent
 * on it goes. Returns how many nodes changed; a healthy file is not touched.
 */
export function repairPageParents(doc: Doc, lib: PdfLib): number {
  const { PDFDict, PDFName, PDFRef, PDFArray } = lib;
  // pdf-lib loads bytes with no trailer catalog (not a PDF at all) and leaves `catalog` undefined.
  const rootRef = doc.catalog instanceof PDFDict ? doc.catalog.get(PDFName.of('Pages')) : undefined;
  if (!(rootRef instanceof PDFRef)) return 0;
  const root = doc.context.lookup(rootRef);
  if (!(root instanceof PDFDict)) return 0;

  // A page some other /Pages node also lists keeps the parent it names, when that node lists it too.
  const listsKid = (ref: import('@cantoo/pdf-lib').PDFRef, kidRef: import('@cantoo/pdf-lib').PDFRef) => {
    const named = doc.context.lookup(ref);
    const kids = named instanceof PDFDict ? doc.context.lookup(named.get(PDFName.of('Kids'))) : undefined;
    return kids instanceof PDFArray && kids.asArray().some((k) => k instanceof PDFRef && k.tag === kidRef.tag);
  };
  let changed = 0;
  if (root.has(PDFName.of('Parent'))) {
    root.delete(PDFName.of('Parent'));
    changed++;
  }
  const seen = new Set<import('@cantoo/pdf-lib').PDFDict>([root]);
  const stack = [{ ref: rootRef, dict: root }];
  for (let node = stack.pop(); node; node = stack.pop()) {
    const kids = doc.context.lookup(node.dict.get(PDFName.of('Kids')));
    if (!(kids instanceof PDFArray)) continue;
    for (const kidRef of kids.asArray()) {
      if (!(kidRef instanceof PDFRef)) continue;
      const kid = doc.context.lookup(kidRef);
      if (!(kid instanceof PDFDict) || seen.has(kid)) continue;
      seen.add(kid);
      const parent = kid.get(PDFName.of('Parent'));
      if (!(parent instanceof PDFRef) || (parent.tag !== node.ref.tag && !listsKid(parent, kidRef))) {
        kid.set(PDFName.of('Parent'), node.ref);
        changed++;
      }
      stack.push({ ref: kidRef, dict: kid });
    }
  }
  return changed;
}

/**
 * What pdf-lib kept of a list it could not parse: the references that lead to a dictionary. Null when an annotation is
 * written inside the list, or is itself one pdf-lib could not parse: pdf.js may show it, so it is not ours to lose.
 */
function readableEntries(doc: Doc, lib: PdfLib, invalid: import('@cantoo/pdf-lib').PDFInvalidObject) {
  const raw = new Uint8Array(invalid.sizeInBytes());
  invalid.copyBytesInto(raw, 0);
  const text = new TextDecoder('latin1').decode(raw).trim();
  if (!text.startsWith('[') || text.includes('<<')) return null;
  const refs = [...text.matchAll(/(\d+)\s+(\d+)\s+R\b/g)]
    .map(([, number, generation]) => lib.PDFRef.of(Number(number), Number(generation)));
  if (refs.some((ref) => doc.context.lookup(ref) instanceof lib.PDFInvalidObject)) return null;
  return refs.filter((ref) => doc.context.lookup(ref) instanceof lib.PDFDict);
}

/**
 * A page whose /Annots is not an array makes pdf-lib's `page.node.Annots()` throw, so Sign could not save it (PDK-297).
 * A list pdf-lib could not parse is written again with the entries that still lead somewhere, which is what pdf.js
 * shows; one we cannot read either stays as it is, for a tool that saves the file without looking at it. Anything else (a
 * number, a dictionary) holds no list, and pdf.js shows no annotations: drop it. Returns how many were mended.
 */
export function mendAnnotationLists(doc: Doc, lib: PdfLib): number {
  const { PDFArray, PDFInvalidObject, PDFName, PDFNull, PDFPageLeaf, PDFRef } = lib;
  const key = PDFName.of('Annots');
  let changed = 0;
  for (const [, page] of doc.context.enumerateIndirectObjects()) {
    if (!(page instanceof PDFPageLeaf)) continue;
    const entry = page.get(key);
    const annots = doc.context.lookup(entry);
    if (!annots || annots === PDFNull || annots instanceof PDFArray) continue;
    if (annots instanceof PDFInvalidObject) {
      const entries = readableEntries(doc, lib, annots);
      if (!entries || !(entry instanceof PDFRef)) continue;
      doc.context.assign(entry, doc.context.obj(entries));
    } else {
      page.delete(key);
    }
    changed++;
  }
  return changed;
}
