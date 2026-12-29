// PDK-176: the saved file's shape, read with pdf-lib: no page object beyond the
// pages a viewer shows, and each covered page draws its one picture and nothing else.
import { describe, it, expect, vi } from 'vitest';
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
    expect(readSavedStructure(out, [0])).toEqual({ hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] });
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

describe('readSavedStructure: what a kept page carries (PDK-178)', () => {
  const secretImage = (d) => d.context.register(d.context.stream('x', { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));

  it('flags a kept page whose resources list a picture its content never draws', async () => {
    const doc = await saved((d, _picture, text) => {
      text.node.Resources().set(N('XObject'), d.context.obj({ Im9: secretImage(d) }));
    });
    expect(readSavedStructure(doc, [0]).undrawnParts).toEqual([1]);
  });

  it('flags it through a form the kept page draws, whose own resources carry the picture', async () => {
    const doc = await saved((d, _picture, text) => {
      const ctx = d.context;
      const fm = ctx.register(ctx.flateStream('', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], Resources: { XObject: { Im9: secretImage(d) } } }));
      text.node.Resources().set(N('XObject'), ctx.obj({ Fm0: fm }));
      text.node.addContentStream(ctx.register(ctx.flateStream('/Fm0 Do')));
    });
    expect(readSavedStructure(doc, [0]).undrawnParts).toEqual([1]);
  });

  it('says what an undrawn part is: a picture and a font', async () => {
    const doc = await saved(async (d, _picture, text) => {
      await d.embedFont(StandardFonts.Courier).then((font) => text.node.setFontDictionary(N('Spare'), font.ref));
      text.node.setXObject(N('Left'), (await d.embedJpg(JPEG)).ref);
    });
    expect(readSavedStructure(doc, [0])).toMatchObject({ undrawnParts: [1], undrawnKinds: ['font', 'image'] });
  });

  it('says an undrawn form is a form, also when its name is written with an escape', async () => {
    const doc = await saved((d, _picture, text) => {
      const ctx = d.context;
      const fm = ctx.register(ctx.flateStream('', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1] }));
      // Saved as /A#2341 and read as "A#41": the decoded name itself holds "#" and two hex digits.
      text.node.setXObject(N('A#2341'), fm);
    });
    expect(readSavedStructure(doc, [0])).toMatchObject({ undrawnParts: [1], undrawnKinds: ['form'] });
  });

  it.each([
    ['a graphics state', (d, text) => text.node.setExtGState(N('Spare'), d.context.register(d.context.obj({ Type: 'ExtGState', ca: 1 })))],
    ['an XObject that is neither a picture nor a form', (d, text) => text.node.setXObject(N('Spare'), d.context.register(d.context.stream('x', { Type: 'XObject', Subtype: 'PS' })))],
  ])('says %s nothing draws is another kind of part', async (_name, add) => {
    const doc = await saved((d, _picture, text) => add(d, text));
    expect(readSavedStructure(doc, [0])).toMatchObject({ undrawnParts: [1], undrawnKinds: ['other'] });
  });

  it('reads each name of a resource list a fixed number of times, however many entries nothing draws', async () => {
    const entries = 200;
    const doc = await saved((d, _picture, text) => {
      const image = secretImage(d);
      for (let i = 0; i < entries; i += 1) text.node.setXObject(N(`Im${i}`), image);
    });
    const decoded = vi.spyOn(PDFName.prototype, 'decodeText');
    try {
      expect(readSavedStructure(doc, [0]).undrawnKinds).toEqual(['image']);
      expect(decoded.mock.calls.length).toBeLessThan(entries * 5);
    } finally {
      decoded.mockRestore();
    }
  });

  // The export keeps every resource of a page it cannot read, so the check flags it: the report must say that is why.
  it('says so when a kept page is flagged only because its content could not be read', async () => {
    const source = await PDFDocument.create({ updateMetadata: false });
    source.addPage([300, 300]);
    const page = source.addPage([300, 300]);
    page.drawText('kept', { x: 20, y: 150, size: 12, font: await source.embedFont(StandardFonts.Helvetica) });
    const unreadable = source.context.stream('x', { Filter: 'NoSuchDecode' });
    page.node.addContentStream(source.context.register(unreadable));
    const out = await PDFDocument.load(await assemble(await reload(source), new Map([[0, { jpeg: JPEG, width: 300, height: 300 }]])), { updateMetadata: false });
    expect(readSavedStructure(out, [0])).toMatchObject({ undrawnParts: [1], undrawnKinds: ['unread'] });
  });

  it('flags every kept page that draws a form carrying an undrawn picture', async () => {
    const doc = await saved((d, _picture, text) => {
      const ctx = d.context;
      const fm = ctx.register(ctx.flateStream('', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], Resources: { XObject: { Im9: secretImage(d) } } }));
      for (const page of [text, d.addPage([300, 300])]) {
        page.node.set(N('Resources'), ctx.obj({ XObject: { Fm0: fm } }));
        page.node.set(N('Contents'), ctx.register(ctx.flateStream('/Fm0 Do')));
      }
    });
    expect(readSavedStructure(doc, [0]).undrawnParts).toEqual([1, 2]);
  });

  it('flags a kept page whose content cannot be read', async () => {
    const doc = await saved((d, _picture, text) => {
      text.node.addContentStream(d.context.register(d.context.stream('junk', { Filter: 'JBIG2Decode' })));
    });
    expect(readSavedStructure(doc, [0]).undrawnParts).toEqual([1]);
  });

  it('reads kept pages only when some page was saved as a picture', async () => {
    const doc = await saved((d, _picture, text) => {
      text.node.Resources().set(N('XObject'), d.context.obj({ Im9: secretImage(d) }));
    });
    expect(readSavedStructure(doc, []).undrawnParts).toEqual([]);
  });
});
