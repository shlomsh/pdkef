/**
 * PDK-176: reads the saved file's shape, not its text. A text search finds a
 * secret only where it can read; this looks at what the file is made of, so it
 * also catches a path nobody has thought of yet:
 *
 * - every page object in the file is a page a viewer shows (a link to a
 *   covered page once carried that page's original, out of the page list);
 * - each covered page draws one picture and nothing else: no text, no other
 *   drawing, no annotation, no resource beyond the picture, no page entry
 *   that could hold a copy (a thumbnail, page actions).
 *
 * Pure over a pdf-lib document the caller opened.
 */
import { PDFArray, PDFDict, PDFName, PDFRawStream, PDFStream, decodePDFRawStream, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import type { SavedStructure } from './types.ts';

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
function pageContent(doc: PDFDocument, contents: PDFObject | undefined): string | null {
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

function isPictureOnly(doc: PDFDocument, pageIndex: number): boolean {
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
  const notOnlyPicture = [...new Set(coveredPages)]
    .filter((pageIndex) => pageIndex >= 0 && pageIndex < pageCount && !isPictureOnly(doc, pageIndex))
    .sort((a, b) => a - b);
  return { hiddenPages, notOnlyPicture };
}
