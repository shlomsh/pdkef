// PDK-180: one rule for the form a saved file carries, read the same way by the export and the check.
import { describe, it, expect } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef, PDFString } from '@cantoo/pdf-lib';
import { formDrawnNames, listedAnnotations, pruneUnshownFields, readFieldTree } from './formFields.ts';

const N = PDFName.of;

/** A parent field with a widget kid a page lists, a widget kid no page lists, and a data kid with no widget. */
async function tree() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const page = doc.addPage([100, 100]);
  const parent = ctx.nextRef();
  const listed = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', Parent: parent, DA: PDFString.of('/Helv 9 Tf') }));
  const unlisted = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', Parent: parent, DA: PDFString.of('/Cour 9 Tf') }));
  const data = ctx.register(ctx.obj({ FT: 'Tx', T: PDFString.of('data'), Parent: parent }));
  ctx.assign(parent, ctx.obj({ FT: 'Tx', T: PDFString.of('name'), Kids: [listed, unlisted, data] }));
  const lonely = ctx.register(ctx.obj({ FT: 'Tx', T: PDFString.of('lonely') }));
  page.node.set(N('Annots'), ctx.obj([listed]));
  return { ctx, page, parent, listed, unlisted, data, lonely };
}

const dict = (ctx: PDFDocument['context'], ref: PDFRef) => ctx.lookup(ref, PDFDict);

describe('formFields', () => {
  it('lists the annotations each page lists, by ref', async () => {
    const { ctx, page, listed } = await tree();
    expect([...listedAnnotations(ctx, [page.node])]).toEqual([listed.tag]);
  });

  it('marks a field shown when a widget under it is listed, and every other node not', async () => {
    const { ctx, page, parent, listed, unlisted, data, lonely } = await tree();
    const shown = readFieldTree(ctx, [parent, lonely], listedAnnotations(ctx, [page.node]));
    expect(shown.get(dict(ctx, parent))).toBe(true);
    expect(shown.get(dict(ctx, listed))).toBe(true);
    expect(shown.get(dict(ctx, unlisted))).toBe(false);
    expect(shown.get(dict(ctx, data))).toBe(false);
    expect(shown.get(dict(ctx, lonely))).toBe(false);
  });

  it('stops at a field that is its own kid', async () => {
    const { ctx, parent } = await tree();
    const kids = dict(ctx, parent).lookup(N('Kids'), PDFArray);
    kids.push(parent);
    expect(readFieldTree(ctx, [parent], new Set()).get(dict(ctx, parent))).toBe(false);
  });

  it('prunes the nodes no listed widget is under, and the roots with none', async () => {
    const { ctx, page, parent, listed, lonely } = await tree();
    expect(pruneUnshownFields(ctx, [parent, lonely], listedAnnotations(ctx, [page.node]))).toEqual([parent]);
    expect(dict(ctx, parent).lookup(N('Kids'), PDFArray).asArray()).toEqual([listed]);
  });

  it('reads the fonts the form default and each node\'s /DA name, as text or hex', async () => {
    const { ctx, parent, listed, unlisted } = await tree();
    dict(ctx, parent).set(N('DA'), PDFHexString.of(Buffer.from('/Tim 0 Tf 0 g').toString('hex')));
    const form = ctx.obj({ DA: PDFString.of('/Form 0 Tf') });
    const used = formDrawnNames(ctx, form, [parent, listed, unlisted].map((ref) => dict(ctx, ref)));
    expect([...(used.get('Font') ?? [])].sort()).toEqual(['Cour', 'Form', 'Helv', 'Tim']);
  });
});
