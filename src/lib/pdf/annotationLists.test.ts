import { describe, expect, it } from 'vitest';
import * as lib from '@cantoo/pdf-lib';
import { openPdfDoc } from './openPdfDoc';

const { PDFDocument, PDFName } = lib;
const ANNOTS = PDFName.of('Annots');
type Doc = lib.PDFDocument;

/** Two pages: the first with the /Annots given, the second with one real link. */
async function build(annots: (doc: Doc) => lib.PDFObject) {
  const doc = await PDFDocument.create();
  doc.addPage().node.set(ANNOTS, annots(doc));
  const link = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9] }));
  doc.addPage().node.set(ANNOTS, doc.context.obj([link]));
  return doc.save();
}

describe('a page whose /Annots is not an array', () => {
  it.each([
    ['a dictionary', (doc: Doc) => doc.context.obj({})],
    ['a reference to a dictionary', (doc: Doc) => doc.context.register(doc.context.obj({}))],
    ['a number', (doc: Doc) => doc.context.obj(0)],
    ['a name', () => PDFName.of('None')],
  ])('%s: pdf-lib cannot read it, the open drops it, and the other page keeps its link', async (_n, annots) => {
    const bytes = await build(annots);
    const broken = await PDFDocument.load(bytes);
    expect(() => broken.getPages()[0].node.Annots()).toThrow(lib.UnexpectedObjectTypeError);

    const [first, second] = (await openPdfDoc(bytes)).doc.getPages();
    expect(first.node.Annots()).toBeUndefined();
    expect(second.node.Annots()?.size()).toBe(1);
  });

  it('leaves an empty list alone', async () => {
    const { doc } = await openPdfDoc(await build((d) => d.context.obj([])));
    expect(doc.getPages()[0].node.Annots()?.size()).toBe(0);
  });
});
