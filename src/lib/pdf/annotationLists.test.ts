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

  /** The first page's list behind a reference, its raw text replaced after saving: `LIST` holds the place. */
  const withRawList = async (list: string) => {
    const doc = await PDFDocument.create();
    const link = () => doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9] }));
    const refs = [link(), link()].map(String);
    doc.addPage().node.set(ANNOTS, doc.context.register(PDFName.of('LIST')));
    const text = Buffer.from(await doc.save({ useObjectStreams: false })).toString('latin1');
    const bytes = new Uint8Array(Buffer.from(text.replace(/\/LIST\s+(?=endobj)/, () => `${list.replace('A', refs[0]).replace('B', refs[1])}\n`), 'latin1'));
    return { bytes, refs };
  };
  const firstList = (doc: Doc) => doc.context.lookup(doc.getPages()[0].node.get(ANNOTS));

  it.each([
    ['a stray word', '[A foo B]', [0, 1]],
    ['a stray bracket', '[A } B]', [0, 1]],
    ['no end', '[A B', [0, 1]],
    ['an entry that leads nowhere', '[A foo 999 0 R]', [0]],
  ])('a list pdf-lib cannot parse keeps its readable entries: %s', async (_n, list, kept) => {
    const { bytes, refs } = await withRawList(list);
    expect(firstList(await PDFDocument.load(bytes))).toBeInstanceOf(lib.PDFInvalidObject);
    const { doc } = await openPdfDoc(bytes);
    expect(doc.getPages()[0].node.Annots()?.asArray().map(String)).toEqual(kept.map((i) => refs[i]));
  });

  it('leaves a list it cannot read either as it is, rather than lose it', async () => {
    const { doc } = await openPdfDoc((await withRawList('[<< /Subtype /Link /P A >> foo]')).bytes);
    expect(firstList(doc)).toBeInstanceOf(lib.PDFInvalidObject);
  });

  it('leaves the list as it is when an entry is an annotation pdf-lib cannot parse', async () => {
    const { bytes, refs } = await withRawList('[A foo B]');
    const text = Buffer.from(bytes).toString('latin1');
    const at = text.indexOf('/Rect', text.indexOf(refs[1].replace('R', 'obj')));
    const cut = text.slice(0, at) + '}oops' + text.slice(at + 5);
    const broken = new Uint8Array(Buffer.from(cut, 'latin1'));
    expect((await PDFDocument.load(broken)).context.lookup(lib.PDFRef.of(Number.parseInt(refs[1], 10)))).toBeInstanceOf(lib.PDFInvalidObject);
    expect(firstList((await openPdfDoc(broken)).doc)).toBeInstanceOf(lib.PDFInvalidObject);
  });

  it('leaves a healthy list alone, in place or behind a reference', async () => {
    const inPlace = await openPdfDoc(await build((d) => d.context.obj([])));
    expect(inPlace.doc.getPages()[0].node.Annots()?.size()).toBe(0);
    const { bytes, refs } = await withRawList('[A B]');
    expect((await openPdfDoc(bytes)).doc.getPages()[0].node.Annots()?.asArray().map(String)).toEqual(refs);
  });
});
