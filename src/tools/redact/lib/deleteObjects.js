// @ts-check
import { PDFDocument, PDFName, PDFArray, PDFDict, PDFRef, PDFStream, decodePDFRawStream } from '@cantoo/pdf-lib';
import { extractPageObjects, getPageContentBytes, ContentStreamDecodeError } from '#editor/adapters/pdf/pdfObjects.js';
import { dropUnreachable } from './reachability.js';
import { dropUndrawn } from './drawnParts.ts';
import { isTwin } from './twins.ts';
import { formPathKey, spanKey } from './spanKey.ts';
import { dropHiddenPages } from '#editor/adapters/pdf/hiddenPages.ts';
import { applyDetailEdits } from './documentTraces.js';
import { linksOverDeleted } from './linksOverDeleted.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { documentFailed, known } from '#lib/telemetry/failed.ts';
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';
import { savePace } from '#lib/pdf/pdfLibPace.ts';

/**
 * @typedef {import('@cantoo/pdf-lib').PDFContext} PDFContext
 * @typedef {import('@cantoo/pdf-lib').PDFPage} PDFPage
 * @typedef {import('@cantoo/pdf-lib').PDFObject} PDFObject
 * @typedef {import('#editor/adapters/pdf/contentStream.js').Box} Box
 * @typedef {import('./drawnParts.ts').Replaced} Replaced
 * @typedef {import('#editor/adapters/pdf/contentStreamWalk.js').PageObject} PageObject
 * @typedef {PageObject & { id: string, rect: NonNullable<PageObject['rect']> }} ListedObject as the page walk returns it
 */

/** A byte range to cut from a page's content, or from a Form's when it has a `formPath`.
 * @typedef {{ start: number, end: number, formPath?: string[], imageRef?: string, replacement?: string | Uint8Array, bbox?: Box }} Span
 */
/** @typedef {Span & { pageIndex: number }} Deletion */

/** What a nested Form copy is taken from: the page's own resources, or an earlier copy.
 * @typedef {{ resources: PDFDict, xobjects: PDFDict }} Level
 * @typedef {Level & { ref: PDFRef, dict: PDFDict, bytes: Uint8Array }} CopyLevel
 */

/** A span to delete sits in a form that does not resolve, so what it marked stays. */
class RedactDeletionNotApplied extends DocumentError {
  /** @param {{ bytes: number | 'unknown', pages: number, deletions: number, missed_spans: number }} facts */
  constructor(facts) {
    super('RedactDeletionNotApplied', 'a deletion found nothing to take out', { kind: 'form_path', ...facts });
  }
}

/**
 * Removes chosen drawing operations from a PDF by rewriting the affected page
 * content streams, leaving every other page byte-identical. An image whose
 * every draw was deleted, and which no page (or form, or annotation
 * appearance) still draws, is dropped from the file as well (RED-26), so a
 * watermark removed on every page is really gone and not just unreferenced.
 *
 * This is the counterpart to `redactPdf`, and deliberately unlike it. Redaction
 * paints over content and must then flatten the page to an image, because a
 * drawn rectangle does not remove what is underneath it. Deletion removes the
 * operation itself, so the page stays vector: text elsewhere on it is still
 * selectable, the file stays small, and nothing is re-encoded.
 *
 * @param {File|Blob|ArrayBuffer|Uint8Array} file source PDF
 * @param {Deletion[]} deletions
 *   byte spans as reported by `extractPageObjects` for that same page
 * @param {import('./saveWork.ts').OnSaveProgress} [onProgress]
 * @param {{ finish?: (doc: PDFDocument) => void, details?: import('./documentTraces.js').DetailEdits, trace?: import('./exportTrace.ts').ExportTrace }} [options]
 *   `finish` edits the output document just before the person's `details`
 *   edits are applied (RED-59); with none, every detail stays but `/Thumb`.
 * @returns {Promise<Blob>}
 */
export async function deleteObjectsFromPdf(file, deletions, onProgress, options = {}) {
  options.trace?.phase('parse');
  // updateMetadata: false so pdf-lib does not itself stamp a new
  // Producer/ModDate into the Info dict on save - an untouched
  // export keeps the source's Info as it came, not pdf-lib's own something.
  // repair: a page list the latest revision lost is rebuilt (DEBT-55); the details read already reported it.
  const { doc } = await openPdfDoc(file, { updateMetadata: false, repair: true, report: false });
  // PDK-176: before any page's /Contents is rewritten, since a hidden copy is matched to its page by the streams they share.
  dropHiddenPages(doc);
  // From here to the saved bytes is the writing of the new file.
  options.trace?.phase('delete');
  // No page is turned into a picture here; a save with boxes too counts them again in redactPdf.
  options.trace?.pages(doc.getPageCount(), 0);

  /** @type {Map<number, Deletion[]>} */
  const byPage = new Map();
  for (const deletion of deletions) {
    if (!byPage.has(deletion.pageIndex)) byPage.set(deletion.pageIndex, []);
    /** @type {Deletion[]} */ (byPage.get(deletion.pageIndex)).push(deletion);
  }

  /** What the edits replace or stop drawing: old content streams, deleted images, and forms with their copies. */
  const replaced = /** @type {Replaced} */ (new Map());
  const pageIndexes = [...byPage.keys()].sort((a, b) => a - b);
  let missed = 0;
  for (const [step, pageIndex] of pageIndexes.entries()) {
    const page = doc.getPage(pageIndex);
    onProgress?.(step / pageIndexes.length, { step: 'delete', page: pageIndex + 1 });

    // Map each deletion to the object it removes, read before the rewrite
    // splices a stream and its byte offsets stop matching `start`/`end`. A
    // deletion inside a Form XObject only matches an object of the same form
    // path: the same offsets mean something else in the page's own stream.
    /** @type {Span[]} */
    const spans = [];
    /** @type {Box[]} */
    const deletedBoxes = [];
    for (const { found, spans: resolved } of resolveDeletions(page, pageIndex, /** @type {Deletion[]} */ (byPage.get(pageIndex)))) {
      const bbox = found?.bbox ?? resolved[0].bbox;
      if (bbox) deletedBoxes.push(bbox);
      if (resolved[0].imageRef) copiesOf(replaced, resolved[0].imageRef);
      for (const ref of found?.imageRefs ?? []) copiesOf(replaced, ref); // a mark's images (RED-55)
      spans.push(...resolved);
    }

    missed += rewritePageContent(doc, page, spans, replaced);
    removeLinksOverDeleted(doc, page, deletedBoxes);
  }

  onProgress?.(1, { step: 'write' });

  if (missed > 0) {
    const bytes = 'byteLength' in file ? file.byteLength : file.size;
    reportError('redact', new RedactDeletionNotApplied({ bytes, pages: doc.getPageCount(), deletions: deletions.length, missed_spans: missed }), 'delete_export');
  }

  // Everything nothing reaches goes (RED-49): what the edits replaced (RED-26, RED-48) and any leftover the source
  // already carried. A replaced part a list still names goes too, unless something still draws it (PDK-214).
  dropUnreachable(doc);
  if (dropUndrawn(doc, replaced)) dropUnreachable(doc);
  options.finish?.(doc);
  applyDetailEdits(doc, options.details ?? {});
  dropUnreachable(doc);

  options.trace?.phase('save');
  const saved = await doc.save(savePace());
  return new Blob([saved], { type: 'application/pdf' });
}

/**
 * Matches each deletion to what it removes, by offsets and form path, against a
 * fresh extraction. A text unit brings its `replacement` (RED-54), or one span per
 * part when several show ops were joined, so the positioning operators between
 * them stay; a deletion saved when a whole `BT ... ET` was the unit matches a
 * block and is cut whole; anything else passes through as given. A matched unit's
 * twins (the same thing drawn again in the same place) go with it, in its result.
 *
 * @param {PDFPage} page
 * @param {number} pageIndex
 * @param {Span[]} deletions
 * @returns {Array<{found: { bbox: Box, imageRefs?: string[] } | undefined, spans: Span[]}>} one per deletion; `found` is
 *   the matched unit or block, and the deletion's own spans come before its twins'
 */
function resolveDeletions(page, pageIndex, deletions) {
  const { objects, blocks } = extractPageObjects(page, pageIndex);
  const stripped = new Set();
  const taken = new Set(deletions.map(spanKey));
  const unitAt = new Map(objects.map((o) => [spanKey(o), o]));

  /**
   * The spans that cut one deletion, `unit` being the object it matched, if any.
   *
   * @param {Span} deletion
   * @param {PageObject | undefined} unit
   * @returns {Span[]}
   */
  const spansOf = (deletion, unit) => {
    const key = formPathKey(deletion);
    const imageRef = deletion.imageRef ?? unit?.imageRef;
    // The enclosing BDC dicts that may repeat the text (RED-55): emptied once, however many units share them.
    const strips = (unit?.strip ?? [])
      .filter(({ start, end }) => !stripped.has(`${key}:${start}:${end}`) && stripped.add(`${key}:${start}:${end}`))
      .map(({ start, end }) => ({ start, end, formPath: deletion.formPath, replacement: '<< >>' }));
    if (unit?.parts) {
      const { start, end, ...rest } = deletion;
      return [...unit.parts.map((part) => ({ ...rest, ...part })), ...strips];
    }
    const replacement = unit?.replacement;
    return [{ ...deletion, imageRef, ...(replacement ? { replacement } : {}) }, ...strips];
  };

  return deletions.map((deletion) => {
    const key = spanKey(deletion);
    const unit = unitAt.get(key);
    const spans = spansOf(deletion, unit);
    const twins = unit ? objects.filter((object) => isTwin(unit, object) && !taken.has(spanKey(object))) : [];
    for (const twin of twins) {
      taken.add(spanKey(twin));
      const { start, end, formPath } = twin;
      spans.push(...spansOf({ start, end, formPath }, twin));
    }
    return { found: unit ?? blocks.find((block) => spanKey(block) === key), spans };
  });
}

/** The `/XObject` dict of a resources dict, if it has one.
 * @param {PDFContext} context
 * @param {PDFDict | undefined} resources
 */
function xobjectDict(context, resources) {
  const found = context.lookup(resources?.get(PDFName.of('XObject')));
  return found instanceof PDFDict ? found : undefined;
}

/**
 * Drops any `/Link` annotation on `page` that sat over one of the objects
 * just deleted (RED-27: CamScanner's footer image and its Link to
 * camscanner.com share the same rectangle). Deliberately any deleted object,
 * text as well as images: a link mostly over something the person removed
 * points at nothing they can see, so keeping it would leave a clickable blank.
 * Never touches `/Widget` or any other annotation subtype.
 *
 * The removed annotation dict and its `/A` action dict are also deleted from
 * the document's context when they are indirect objects: pdf-lib's `save`
 * writes every object still registered there, so leaving them in would keep
 * the tracking URI in the saved bytes even after the annotation reference is
 * gone from `/Annots`.
 *
 * @param {PDFDocument} doc
 * @param {PDFPage} page
 * @param {Box[]} deletedBoxes
 */
function removeLinksOverDeleted(doc, page, deletedBoxes) {
  if (deletedBoxes.length === 0) return;

  const context = doc.context;
  const annotsRef = page.node.get(PDFName.of('Annots'));
  const annots = context.lookup(annotsRef);
  if (!(annots instanceof PDFArray)) return;

  /** @type {Array<{ index: number, rect: [number, number, number, number], ref: PDFObject, annot: PDFDict }>} */
  const links = []; // { index, rect, ref }
  for (let index = 0; index < annots.size(); index += 1) {
    const ref = annots.get(index);
    const annot = context.lookup(ref);
    if (!(annot instanceof PDFDict)) continue;
    if (/** @type {PDFName | undefined} */ (context.lookup(annot.get(PDFName.of('Subtype'))))?.asString?.() !== '/Link') continue;
    const rect = /** @type {PDFArray | undefined} */ (context.lookup(annot.get(PDFName.of('Rect'))))?.asRectangle?.();
    if (!rect) continue;
    links.push({ index, rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height], ref, annot });
  }
  if (links.length === 0) return;

  const dropped = linksOverDeleted(
    links.map((link) => link.rect),
    deletedBoxes,
  );
  if (dropped.length === 0) return;

  const droppedIndexes = new Set(dropped.map((i) => links[i].index));
  const survivors = [];
  for (let index = 0; index < annots.size(); index += 1) {
    if (!droppedIndexes.has(index)) survivors.push(annots.get(index));
  }

  if (survivors.length === 0) {
    page.node.delete(PDFName.of('Annots'));
  } else {
    const newAnnots = context.obj(survivors);
    page.node.set(PDFName.of('Annots'), newAnnots);
  }
  if (annotsRef instanceof PDFRef) context.delete(annotsRef);

  for (const dropIndex of dropped) {
    const { ref, annot } = links[dropIndex];
    const actionRef = annot.get(PDFName.of('A'));
    if (actionRef instanceof PDFRef) context.delete(actionRef);
    if (ref instanceof PDFRef) context.delete(ref);
  }
}

/**
 * Rewrites one page with the given byte spans cut out, in place on `doc`.
 * Shared by `deleteObjectsFromPdf` (the real export) and
 * `buildDeletePreviewPage` (an on-screen preview of the same page), so the
 * two can never drift: whatever the download writes is exactly what the
 * screen already showed.
 *
 * A span without a `formPath` is in the page's own content stream. A span
 * with one is in a Form XObject the page draws (RED-29): the forms along the
 * path are copied for this page and the copies edited, so a Form that other
 * pages share is never changed under them.
 *
 * @param {PDFDocument} doc the document `page` belongs to (owns the context
 *   that the rewritten streams are registered against)
 * @param {PDFPage} page
 * @param {Span[]} spans
 * @param {Replaced} [replaced] collects the original Forms a copy replaced and the
 *   page's old `/Contents` streams, for `dropUndrawn` (RED-48)
 * @returns {number} how many spans named a form that does not resolve, so nothing was cut for them
 */
export function rewritePageContent(doc, page, spans, replaced = new Map()) {
  const pageSpans = spans.filter((span) => !span.formPath?.length);
  const formSpans = spans.filter((span) => span.formPath?.length);

  if (formSpans.length === 0 || pageSpans.length > 0) {
    const rewritten = spliceOut(getPageContentBytes(page), pageSpans);
    noteOldContents(doc.context, page, replaced);
    // One merged stream replaces however many the page had. Offsets were
    // computed against the merged buffer, so the two must agree.
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(rewritten)));
  }
  return formSpans.length > 0 ? rewriteFormContent(doc, page, formSpans, replaced) : 0;
}

/**
 * Adds the ref tags of the page's current `/Contents` (a ref to a stream, to an
 * array, or a direct array of refs) to `replaced`, before the rewrite
 * replaces them: pdf-lib saves every registered object, so an old stream left
 * behind would still carry the deleted text (RED-48).
 *
 * @param {PDFContext} context
 * @param {PDFPage} page
 * @param {Replaced} replaced
 */
function noteOldContents(context, page, replaced) {
  const contents = page.node.get(PDFName.of('Contents'));
  const array = context.lookup(contents);
  for (const entry of [contents, ...(array instanceof PDFArray ? array.asArray() : [])]) {
    if (entry instanceof PDFRef) copiesOf(replaced, entry.tag);
  }
}

/**
 * The copies of a replaced object, by the ref tag of the page each was made for; asking marks it as replaced.
 *
 * @param {Replaced} replaced
 * @param {string} tag
 */
function copiesOf(replaced, tag) {
  const copies = replaced.get(tag) ?? new Map();
  replaced.set(tag, copies);
  return copies;
}

function refFromTag(/** @type {string} */ tag) {
  const [objectNumber, generationNumber] = tag.split(' ').map(Number);
  return PDFRef.of(objectNumber, generationNumber);
}

/** A direct copy of a dict's entries, so editing it never touches the original.
 * @param {PDFContext} context
 * @param {PDFDict | undefined} dict
 * @param {string[]} [skip]
 */
function cloneDict(context, dict, skip = []) {
  const copy = PDFDict.withContext(context);
  for (const [key, value] of dict?.entries() ?? []) {
    if (!skip.includes(key.asString())) copy.set(key, value);
  }
  return copy;
}

/**
 * Gives an editing level its own `/Resources` and `/XObject` dicts, cloned
 * from the effective ones: the originals may be inherited from the Pages tree
 * or shared with other pages and forms.
 *
 * @param {PDFContext} context
 * @param {PDFDict | undefined} effective
 */
function openResources(context, effective) {
  const resources = cloneDict(context, effective);
  const xobjects = cloneDict(context, xobjectDict(context, effective));
  resources.set(PDFName.of('XObject'), xobjects);
  return { resources, xobjects };
}

/**
 * Cuts the spans that sit inside Form XObjects out of copies of those forms
 * (RED-29). Never edits a form in place: each form along a path is copied once
 * per page, the parent (the page, or the previous copy) is repointed at the
 * copy, and only the copy's content loses the span.
 *
 * @param {PDFDocument} doc
 * @param {PDFPage} page
 * @param {Span[]} spans
 * @param {Replaced} replaced
 * @returns {number} spans left in place because their path does not resolve
 */
function rewriteFormContent(doc, page, spans, replaced) {
  const { context } = doc;
  const root = openResources(context, page.node.Resources());
  page.node.set(PDFName.of('Resources'), root.resources);

  /** @type {Map<string, CopyLevel | undefined>} */
  const copies = new Map(); // path prefix -> editing level
  /** @type {Map<string, Span[]>} */
  const groups = new Map(); // full path -> its spans
  for (const span of spans) {
    const key = formPathKey(span);
    if (!groups.has(key)) groups.set(key, []);
    /** @type {Span[]} */ (groups.get(key)).push(span);
  }

  /** @type {Array<{ level: CopyLevel, group: Span[] }>} */
  const owners = [];
  let missed = 0;
  for (const [, group] of groups) {
    const path = /** @type {string[]} */ (group[0].formPath);
    /** @type {Level | undefined} */
    let level = root;
    for (let i = 0; i < path.length && level; i += 1) {
      const prefix = path.slice(0, i + 1).join('>');
      if (!copies.has(prefix)) copies.set(prefix, copyForm(context, level, path[i]));
      const copy = copies.get(prefix);
      if (copy) copiesOf(replaced, path[i]).set(page.ref.tag, copy.ref);
      level = copy;
    }
    // A path that does not resolve in this document offers nothing to delete.
    if (level && level !== root) owners.push({ level: /** @type {CopyLevel} */ (level), group });
    else missed += group.length;
  }

  for (const { level, group } of owners) {
    level.bytes = spliceOut(level.bytes, group);
  }
  for (const level of copies.values()) {
    if (!level) continue;
    const stream = context.flateStream(level.bytes);
    for (const [key, value] of level.dict.entries()) stream.dict.set(key, value);
    context.assign(level.ref, stream);
  }
  return missed;
}

/**
 * Copies the form that `parent` draws as `tag` into a new object (decoded
 * content, the original's dict without its filters) and repoints every name in
 * the parent that held the old ref. Returns undefined when nothing in the
 * parent names that form.
 *
 * @param {PDFContext} context
 * @param {Level} parent
 * @param {string} tag
 * @returns {CopyLevel | undefined}
 */
function copyForm(context, parent, tag) {
  const names = [];
  for (const [key, value] of parent.xobjects.entries()) {
    if (value instanceof PDFRef && value.tag === tag) names.push(key);
  }
  const original = context.lookup(refFromTag(tag));
  if (names.length === 0 || !(original instanceof PDFStream)) return undefined;

  const dict = cloneDict(context, original.dict, ['/Filter', '/DecodeParms', '/Length', '/Resources']);
  const own = context.lookup(original.dict.get(PDFName.of('Resources')));
  // A form with no resources of its own draws with its parent's.
  const { resources, xobjects } = openResources(context, own instanceof PDFDict ? own : parent.resources);
  dict.set(PDFName.of('Resources'), resources);

  const ref = context.nextRef();
  for (const key of names) parent.xobjects.set(key, ref);
  return { ref, dict, resources, xobjects, bytes: decodePDFRawStream(/** @type {import('@cantoo/pdf-lib').PDFRawStream} */ (original)).decode() };
}

/**
 * The source a delete preview is built from: the file the person opened, its lost page list repaired (DEBT-55).
 * Not reported: the details read already counted that repair for this open.
 *
 * @param {ArrayBuffer|Uint8Array} bytes
 * @returns {Promise<PDFDocument>}
 */
export async function openPreviewSource(bytes) {
  return (await openPdfDoc(bytes, { repair: true, report: false })).doc;
}

/**
 * Builds a standalone, single-page PDF that previews what one page will look
 * like once the given spans are deleted, for the on-screen canvas to render
 * before the user downloads anything (RED-13: "what you see is what you
 * save"). Copies just that page into a fresh document rather than rewriting
 * the whole source, so a many-page file's preview stays cheap to rebuild as
 * marks are added or undone.
 *
 * @param {PDFDocument} sourceDoc an already loaded source document (callers
 *   load it once per file and reuse it across pages/rebuilds)
 * @param {number} pageIndex
 * @param {Array<{start: number, end: number, formPath?: string[]}>} spans
 *   a `formPath` names forms of `sourceDoc`; they are translated to the copy
 * @returns {Promise<Uint8Array>}
 */
export async function buildDeletePreviewPage(sourceDoc, pageIndex, spans) {
  const previewDoc = await PDFDocument.create();
  const [copiedPage] = await previewDoc.copyPages(sourceDoc, [pageIndex]);
  previewDoc.addPage(copiedPage);
  const resolved = resolveDeletions(sourceDoc.getPage(pageIndex), pageIndex, spans).flatMap((r) => r.spans);
  const translated = translateFormPaths(sourceDoc, sourceDoc.getPage(pageIndex), previewDoc, copiedPage, resolved);
  const missed = resolved.length - translated.length + rewritePageContent(previewDoc, copiedPage, translated);
  if (missed > 0) {
    reportError('redact', new RedactDeletionNotApplied({ bytes: 'unknown', pages: sourceDoc.getPageCount(), deletions: spans.length, missed_spans: missed }), 'delete_preview');
  }
  dropUnreachable(previewDoc);
  return previewDoc.save();
}

/**
 * `copyPages` renumbers every object, so a `formPath` of the source's refs is
 * rewritten to the copied page's by walking both trees in step, matching forms
 * by the name the parent draws them under. A span whose path does not resolve
 * is dropped.
 *
 * @param {PDFDocument} sourceDoc
 * @param {PDFPage} sourcePage
 * @param {PDFDocument} previewDoc
 * @param {PDFPage} copiedPage
 * @param {Span[]} spans
 */
function translateFormPaths(sourceDoc, sourcePage, previewDoc, copiedPage, spans) {
  const translated = [];
  for (const span of spans) {
    if (!span.formPath?.length) {
      translated.push(span);
      continue;
    }
    let sourceResources = sourcePage.node.Resources();
    let previewResources = copiedPage.node.Resources();
    const path = [];
    for (const tag of span.formPath) {
      const sourceXObjects = xobjectDict(sourceDoc.context, sourceResources);
      const previewXObjects = xobjectDict(previewDoc.context, previewResources);
      const key = [...(sourceXObjects?.entries() ?? [])].find(([, v]) => v instanceof PDFRef && v.tag === tag)?.[0];
      const copied = key && previewXObjects?.get(key);
      if (!(copied instanceof PDFRef)) {
        path.length = 0;
        break;
      }
      path.push(copied.tag);
      const sourceForm = sourceDoc.context.lookup(/** @type {PDFDict} */ (sourceXObjects).get(/** @type {PDFName} */ (key)));
      const previewForm = previewDoc.context.lookup(copied);
      const sourceOwn = sourceDoc.context.lookup(/** @type {PDFStream | undefined} */ (sourceForm)?.dict?.get(PDFName.of('Resources')));
      const previewOwn = previewDoc.context.lookup(/** @type {PDFStream | undefined} */ (previewForm)?.dict?.get(PDFName.of('Resources')));
      if (sourceOwn instanceof PDFDict) sourceResources = sourceOwn;
      if (previewOwn instanceof PDFDict) previewResources = previewOwn;
    }
    if (path.length === span.formPath.length) translated.push({ ...span, formPath: path });
  }
  return translated;
}

/**
 * Cuts byte ranges out of a content stream.
 *
 * Ranges are applied back to front so earlier offsets stay valid, and each cut
 * leaves a newline behind: the removed span sat between two tokens, and butting
 * its neighbours together could fuse them into one. A range with a `replacement`
 * leaves that, between newlines, instead (RED-54: the advance-only `TJ` that
 * keeps later text in place). Where ranges overlap, a range that contains the
 * other keeps its own replacement; partly overlapping ranges merge into a plain cut.
 *
 * @param {Uint8Array} bytes
 * @param {Array<{start: number, end: number, replacement?: string|Uint8Array}>} ranges
 * @returns {Uint8Array}
 */
export function spliceOut(bytes, ranges) {
  const ordered = [...ranges].sort((a, b) => a.start - b.start || b.end - a.end);

  const merged = [];
  for (const range of ordered) {
    const last = merged[merged.length - 1];
    // Ranges that only touch stay apart: each keeps its own replacement.
    if (!last || range.start >= last.end) merged.push({ ...range });
    else if (range.end > last.end) {
      last.end = range.end;
      delete last.replacement;
    }
  }

  const encoder = new TextEncoder();
  const newline = new Uint8Array([0x0a]);
  const pieces = [];
  let cursor = 0;
  for (const range of merged) {
    const start = Math.max(0, Math.min(range.start, bytes.length));
    const end = Math.max(start, Math.min(range.end, bytes.length));
    pieces.push(bytes.subarray(cursor, start));
    if (range.replacement) {
      const text = typeof range.replacement === 'string' ? encoder.encode(range.replacement) : range.replacement;
      pieces.push(newline, text, newline);
    } else pieces.push(newline);
    cursor = end;
  }
  pieces.push(bytes.subarray(cursor));

  const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const piece of pieces) {
    out.set(piece, offset);
    offset += piece.length;
  }
  return out;
}

/**
 * Lists the deletable objects on every page, for the UI's hover targets.
 *
 * A page whose content stream this lexer cannot fully model (an unusual
 * operator sequence, a font it can't read metrics from) is skipped rather than
 * failing the whole file: it simply offers nothing to click, which matches the
 * "what you see is what you get, no highlight means no delete" rule the rest
 * of this feature follows.
 *
 * @param {File|Blob|ArrayBuffer|Uint8Array} file
 * @returns {Promise<ListedObject[]>} objects carrying `rect` in page percentages
 */
export async function listDeletableObjects(file) {
  const { doc } = await openPdfDoc(file, { repair: true, report: false });
  /** @type {ListedObject[]} */
  const all = [];
  for (let i = 0; i < doc.getPageCount(); i += 1) {
    try {
      const { objects } = extractPageObjects(doc.getPage(i), i);
      all.push(.../** @type {ListedObject[]} */ (objects));
    } catch (err) {
      // expected: a damaged content stream is the person's file, not our bug; the page just offers nothing to click.
      if (err instanceof ContentStreamDecodeError) continue;
      const bytes = 'byteLength' in file ? file.byteLength : file.size;
      reportError('redact', documentFailed('RedactListPageObjects', err, { bytes: known(bytes), pages: doc.getPageCount(), page: i + 1 }), 'list_objects');
      console.error(`Could not read deletable objects on page ${i + 1}`, err);
    }
  }
  return all;
}
