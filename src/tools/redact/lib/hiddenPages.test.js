// PDK-176: the Delete path keeps the file's own structure, so a hidden copy of a
// page (Merge, Split and Edit Pages leave them: pdf-lib's copyPages copies a
// page again for every widget whose /P points at it) used to keep the page's
// old content, deleted text included. The save now points every reference to
// such a copy at the page it copies, or drops it, and the copy leaves the file.
import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDocument, PDFName, PDFNull, PDFStream, PDFString, StandardFonts, decodePDFRawStream } from '@cantoo/pdf-lib';
import { deleteObjectsFromPdf, listDeletableObjects } from './deleteObjects.js';
import { dropHiddenPages } from '#editor/adapters/pdf/hiddenPages.ts';
import { dropUnreachable } from './reachability.js';
import { withPreviews } from './objectPreviews.test-helper.js';
import { readSavedStructure } from './check/savedStructure.ts';

const N = PDFName.of;
const SECRET = 'HiddenCopySecret';
// The corpus realForms.test.js reads; this US tax form came out of copyPages with hidden pages.
const CORPUS_DIR = path.resolve(__dirname, '../../../../spikes/red-01/corpus');
const FORM = 'real-world-irs-1040-2024.pdf';

const load = (bytes) => PDFDocument.load(bytes, { updateMetadata: false });
const deleteOnly = async (bytes, deletions) => new Uint8Array(await (await deleteObjectsFromPdf(bytes, deletions)).arrayBuffer());

/** What Merge, Split and Edit Pages write: the pages through one copyPages call. */
async function throughCopyPages(bytes) {
  const source = await load(bytes);
  const out = await PDFDocument.create({ updateMetadata: false });
  for (const page of await out.copyPages(source, source.getPageIndices())) out.addPage(page);
  return new Uint8Array(await out.save({ useObjectStreams: false }));
}

const annots = (doc, page) => {
  const list = doc.context.lookup(page.node.get(N('Annots')));
  return list instanceof PDFArray ? list.asArray().map((ref) => doc.context.lookup(ref)) : [];
};

/** True when a decoded stream holds `text`, as written or hex-encoded (drawText writes hex). */
function holds(doc, text) {
  const hex = Buffer.from(text).toString('hex');
  return doc.context.enumerateIndirectObjects().some(([, o]) => {
    if (!(o instanceof PDFStream)) return false;
    let s;
    try { s = Buffer.from(decodePDFRawStream(o).decode()).toString('latin1'); } catch { return false; } // expected: an image codec
    return s.includes(text) || s.toLowerCase().includes(hex);
  });
}

describe('the Delete path leaves no hidden copy of a page', () => {
  it('a deleted word does not survive in a hidden copy of its page', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([612, 792]);
    page.drawText(SECRET, { x: 72, y: 700, size: 12, font });
    page.drawText('KeepWord', { x: 72, y: 680, size: 12, font });
    const widget = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('f'), Rect: [72, 600, 200, 620], P: page.ref }));
    page.node.set(N('Annots'), doc.context.obj([widget]));
    const copied = await throughCopyPages(await doc.save({ useObjectStreams: false }));
    // Non-vacuity: the copy pass did leave a hidden page.
    expect(readSavedStructure(await load(copied), []).hiddenPages).toBeGreaterThan(0);

    const objects = await withPreviews(copied, await listDeletableObjects(copied));
    const target = objects.find((o) => o.preview?.includes(SECRET));
    const out = await load(await deleteOnly(copied, [target]));
    expect(holds(out, SECRET)).toBe(false);
    expect(holds(out, 'KeepWord')).toBe(true);
    expect(readSavedStructure(out, []).hiddenPages).toBe(0);
    const [kept] = annots(out, out.getPage(0));
    expect(kept.get(N('P'))).toBe(out.getPage(0).ref);
  });

  it('a real form through copyPages, then a Delete-only save, keeps every page and widget with no hidden page', async () => {
    const copied = await throughCopyPages(new Uint8Array(fs.readFileSync(path.join(CORPUS_DIR, FORM))));
    const before = await load(copied);
    expect(readSavedStructure(before, []).hiddenPages).toBeGreaterThan(0);
    const out = await load(await deleteOnly(copied, []));
    expect(readSavedStructure(out, []).hiddenPages).toBe(0);
    expect(out.getPageCount()).toBe(before.getPageCount());
    out.getPages().forEach((page, i) => {
      const widgets = annots(out, page);
      expect(widgets).toHaveLength(annots(before, before.getPage(i)).length);
      const owners = widgets.filter((widget) => widget.has(N('P'))).map((widget) => widget.get(N('P')));
      expect(owners.every((owner) => owner === page.ref)).toBe(true);
    });
  });
});

describe('dropHiddenPages', () => {
  it('points a link at the page a hidden copy shares its content with, and drops a reference to a copy of nothing shown', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const ctx = doc.context;
    const [p1, p2] = [doc.addPage([300, 300]), doc.addPage([300, 300])];
    p1.drawText('one', { x: 20, y: 20, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) });
    const copyOfOne = ctx.register(ctx.obj({ Type: 'Page', MediaBox: [0, 0, 300, 300], Contents: p1.node.get(N('Contents')) }));
    const stray = ctx.register(ctx.obj({ Type: 'Page', MediaBox: [0, 0, 300, 300], Contents: ctx.register(ctx.flateStream(`BT (${SECRET}) Tj ET`)) }));
    const toCopy = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest: [copyOfOne, 'Fit'] }));
    const toStray = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], A: { S: 'GoTo', D: [stray, 'Fit'] } }));
    p2.node.set(N('Annots'), ctx.obj([toCopy, toStray]));

    expect(dropHiddenPages(doc)).toBe(2);
    dropUnreachable(doc);
    const out = await load(await doc.save());
    expect(readSavedStructure(out, []).hiddenPages).toBe(0);
    expect(holds(out, SECRET)).toBe(false);
    const [first, second] = annots(out, out.getPage(1));
    expect(out.context.lookup(first.get(N('Dest'))).get(0)).toBe(out.getPage(0).ref);
    // A destination with no page means nothing, so the GoTo action leaves whole.
    expect(second.has(N('A'))).toBe(false);
  });

  it('matches a hidden copy to the page that shares the most of its content, not the first sharing a header', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const ctx = doc.context;
    const stream = (text) => ctx.register(ctx.flateStream(text));
    const header = stream('0 0 m 9 9 l S');
    const [p1, p2] = [doc.addPage([300, 300]), doc.addPage([300, 300])];
    p1.node.set(N('Contents'), ctx.obj([header, stream('BT (one) Tj ET')]));
    const two = stream('BT (two) Tj ET');
    p2.node.set(N('Contents'), ctx.obj([header, two]));
    const copyOfTwo = ctx.register(ctx.obj({ Type: 'Page', MediaBox: [0, 0, 300, 300], Contents: [header, two] }));
    const widget = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 9, 9], P: copyOfTwo }));
    p2.node.set(N('Annots'), ctx.obj([widget]));

    dropHiddenPages(doc);
    expect(ctx.lookup(widget).get(N('P'))).toBe(p2.ref);
  });

  it('takes out a destination whose page is a stray copy: a /Dest entry, a named destination and one held by reference', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const ctx = doc.context;
    const page = doc.addPage([300, 300]);
    const stray = ctx.register(ctx.obj({ Type: 'Page', MediaBox: [0, 0, 300, 300], Contents: ctx.register(ctx.flateStream(`BT (${SECRET}) Tj ET`)) }));
    const kept = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest: [page.ref, 'Fit'] }));
    const toStray = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest: [stray, 'XYZ', 0, 300, 0] }));
    const heldDest = ctx.register(ctx.obj([stray, 'Fit']));
    const viaRef = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest: heldDest }));
    page.node.set(N('Annots'), ctx.obj([kept, toStray, viaRef]));
    const heldNamed = ctx.register(ctx.obj([stray, 'Fit']));
    const names = ctx.obj({ Names: [PDFString.of('a'), [stray, 'Fit'], PDFString.of('b'), heldNamed, PDFString.of('c'), [page.ref, 'Fit']] });
    doc.catalog.set(N('Names'), ctx.obj({ Dests: ctx.register(names) }));

    expect(dropHiddenPages(doc)).toBe(1);
    expect(ctx.lookup(kept).get(N('Dest')).get(0)).toBe(page.ref);
    expect(ctx.lookup(toStray).has(N('Dest'))).toBe(false);
    // One held by reference becomes the null object, so what points at it means nothing and changes not.
    expect(ctx.lookup(ctx.lookup(viaRef).get(N('Dest')))).toBe(PDFNull);
    // A name tree's /Names pairs a name with its value; every pair stays aligned.
    const pairs = names.get(N('Names'));
    expect(pairs.size()).toBe(6);
    expect(pairs.get(1)).toBe(PDFNull);
    expect(ctx.lookup(pairs.get(3))).toBe(PDFNull);
    expect(pairs.get(5).get(0)).toBe(page.ref);
  });

  it('leaves a GoTo it did not change alone, a structure destination (/SD) with no /D included', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const ctx = doc.context;
    const page = doc.addPage([300, 300]);
    ctx.register(ctx.obj({ Type: 'Page', MediaBox: [0, 0, 300, 300] }));
    const toStructure = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], A: { S: 'GoTo', SD: [ctx.register(ctx.obj({ Type: 'StructElem' })), 'Fit'] } }));
    page.node.set(N('Annots'), ctx.obj([toStructure]));

    expect(dropHiddenPages(doc)).toBe(1);
    expect(ctx.lookup(toStructure).has(N('A'))).toBe(true);
  });
});
