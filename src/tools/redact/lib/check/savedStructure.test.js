// PDK-176: the saved file's shape, read with pdf-lib: no page object beyond the
// pages a viewer shows, and each covered page draws its one picture and nothing else.
import { describe, it, expect } from 'vitest';
import { PDFDocument, PDFName, PDFPageLeaf, StandardFonts } from '@cantoo/pdf-lib';
import { buildImageOnlyPage } from '#editor/adapters/pdf/rasterPage.js';
import { assemble } from '../redact.js';
import { readSavedStructure } from './savedStructure.ts';

const JPEG = Uint8Array.from(Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
));
const N = PDFName.of;
const reload = async (doc) => PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });

/** A saved file as Redact writes it: page 0 a picture, page 1 a page with text. */
async function saved(mutate = () => {}) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const picture = await buildImageOnlyPage(doc, JPEG, 300, 300);
  const text = doc.addPage([300, 300]);
  text.drawText('kept', { x: 20, y: 150, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) });
  await mutate(doc, picture, text);
  return reload(doc);
}

describe('readSavedStructure', () => {
  it('finds nothing wrong in a file Redact wrote, with links between its pages', async () => {
    const source = await PDFDocument.create({ updateMetadata: false });
    const [p1, p2] = [source.addPage([300, 300]), source.addPage([300, 300])];
    const link = source.context.register(source.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest: [p1.ref, 'Fit'] }));
    p2.node.set(N('Annots'), source.context.obj([link]));
    const loaded = await reload(source);
    const out = await PDFDocument.load(await assemble(loaded, new Map([[0, { jpeg: JPEG, width: 300, height: 300 }]])), { updateMetadata: false });
    expect(readSavedStructure(out, [0])).toEqual({ hiddenPages: 0, notOnlyPicture: [] });
  });

  it('counts a page object outside the page list, reached from a link or reached from nothing', async () => {
    const doc = await saved((d, _picture, text) => {
      const ctx = d.context;
      const hidden = ctx.register(PDFPageLeaf.withContextAndParent(ctx, d.catalog.get(N('Pages'))));
      ctx.register(PDFPageLeaf.withContextAndParent(ctx, d.catalog.get(N('Pages'))));
      text.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest: [hidden, 'Fit'] }))]));
    });
    expect(readSavedStructure(doc, [0]).hiddenPages).toBe(2);
  });

  it('flags a covered page that also draws text', async () => {
    const doc = await saved(async (d, picture) => {
      picture.drawText('over', { x: 20, y: 20, size: 12, font: await d.embedFont(StandardFonts.Helvetica) });
    });
    expect(readSavedStructure(doc, [0]).notOnlyPicture).toEqual([0]);
  });

  it('flags a covered page that draws its picture twice, or a second picture', async () => {
    const twice = await saved((d, picture) => {
      const [name] = d.context.lookup(picture.node.Resources().get(N('XObject'))).keys();
      picture.node.addContentStream(d.context.register(d.context.flateStream(`q ${name} Do Q`)));
    });
    expect(readSavedStructure(twice, [0]).notOnlyPicture).toEqual([0]);
    const second = await saved(async (d, picture) => {
      picture.drawImage(await d.embedJpg(JPEG), { x: 0, y: 0, width: 9, height: 9 });
    });
    expect(readSavedStructure(second, [0]).notOnlyPicture).toEqual([0]);
  });

  it('flags a covered page with an annotation, a thumbnail, or a resource beyond its picture', async () => {
    const withLink = await saved((d, picture) => {
      picture.node.set(N('Annots'), d.context.obj([d.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9] })]));
    });
    const withThumb = await saved((d, picture) => {
      picture.node.set(N('Thumb'), d.context.register(d.context.flateStream('x')));
    });
    const withFont = await saved(async (d, picture) => {
      const font = await d.embedFont(StandardFonts.Courier);
      picture.node.Resources().set(N('Font'), d.context.obj({ F9: font.ref }));
    });
    for (const doc of [withLink, withThumb, withFont]) expect(readSavedStructure(doc, [0]).notOnlyPicture).toEqual([0]);
  });

  it('flags a covered page that is not a picture at all, and reads only the covered pages', async () => {
    const doc = await saved();
    expect(readSavedStructure(doc, [1]).notOnlyPicture).toEqual([1]);
    expect(readSavedStructure(doc, []).notOnlyPicture).toEqual([]);
    expect(readSavedStructure(doc, [5]).notOnlyPicture).toEqual([]);
  });
});
