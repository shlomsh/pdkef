// PDK-258: a page someone took out must not stay inside the saved file. A link, a form field or a shared resource
// list on a kept page used to bring it along, out of sight but readable.
import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFStream, PDFString, StandardFonts, decodePDFRawStream, type PDFObject, type PDFPage, type PDFRawStream } from '@cantoo/pdf-lib';
import { editPages } from '../../tools/edit-pages/lib/editPages.js';
import { mergePdfs } from '../../tools/merge/lib/merge.js';
import { splitPdf } from '../../tools/split/lib/split.js';

const SECRET = 'SECRET_PAGE_TWO';
const N = PDFName.of;
/** One grey pixel. */
const JPEG = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64'));
type Mutate = (doc: PDFDocument, pages: PDFPage[]) => void;

/** Three pages; the second says the secret. */
async function source(mutate: Mutate): Promise<File> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = ['page one', SECRET, 'page three'].map((text) => {
    const page = doc.addPage([300, 300]);
    page.drawText(text, { x: 20, y: 150, size: 12, font });
    return page;
  });
  mutate(doc, pages);
  const bytes = await doc.save({ useObjectStreams: false });
  return new File([bytes as BlobPart], 'source.pdf', { type: 'application/pdf' });
}

/** Whether the secret is in any object: a string, or a stream as written or in drawText's hex. */
function holdsSecret(doc: PDFDocument): boolean {
  const hex = Buffer.from(SECRET).toString('hex');
  return doc.context.enumerateIndirectObjects().some(([, obj]) => {
    let text = obj.toString();
    if (obj instanceof PDFStream) {
      try { text += Buffer.from(decodePDFRawStream(obj as PDFRawStream).decode()).toString('latin1'); } catch { /* expected: not a text stream */ }
    }
    return text.includes(SECRET) || text.toLowerCase().includes(hex);
  });
}

const load = async (blob: Blob) => PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false });

/** Each tool saving pages 1 and 3 of the source, as one file. */
const tools: Array<[string, (file: File) => Promise<Blob>]> = [
  ['Split', async (file) => (await splitPdf(file, { pageNumbers: [1, 3], mode: 'combined' } as never))[0]!.blob],
  ['Remove Pages', (file) => editPages(file, { removedPageNums: new Set([2]) } as never, undefined, undefined)],
  ['Merge', (file) => mergePdfs([file], { plan: [0, 1, 2].map((pageIndex) => ({ fileIndex: 0, pageIndex, rotation: 0, skipped: pageIndex === 1 })) }, undefined, undefined)],
];

const annots = (doc: PDFDocument, index: number): PDFDict[] => {
  const list = doc.context.lookup(doc.getPage(index).node.get(N('Annots')));
  return list instanceof PDFArray ? list.asArray().map((item) => doc.context.lookup(item, PDFDict)) : [];
};
const setAnnots = (doc: PDFDocument, page: PDFPage, refs: PDFRef[]) => page.node.set(N('Annots'), doc.context.obj(refs));
const linkTo = (doc: PDFDocument, page: PDFPage) =>
  doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50], Dest: [page.ref, 'Fit'] }));
const textField = (doc: PDFDocument, name: string, value: string) =>
  doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of(name), V: PDFString.of(value), Rect: [0, 0, 90, 20] }));
const setForm = (doc: PDFDocument, fields: PDFRef[]) =>
  doc.catalog.set(N('AcroForm'), doc.context.obj({ Fields: fields, NeedAppearances: true, DA: PDFString.of('/Helv 0 Tf 0 g') }));

const linked: Mutate = (doc, pages) => setAnnots(doc, pages[0]!, [linkTo(doc, pages[1]!), linkTo(doc, pages[2]!)]);
const form: Mutate = (doc, pages) => {
  const kept = textField(doc, 'kept', 'Dana');
  const removed = textField(doc, 'removed', SECRET);
  // Both under one container, so the kept field leads to the removed one.
  const parent = doc.context.register(doc.context.obj({ T: PDFString.of('person'), Kids: [kept, removed] }));
  for (const ref of [kept, removed]) doc.context.lookup(ref, PDFDict).set(N('Parent'), parent);
  setAnnots(doc, pages[0]!, [kept]);
  setAnnots(doc, pages[1]!, [removed]);
  setForm(doc, [parent]);
};
/** A field above its widget, its value an object of its own: withdrawn after that value was copied. */
const indirectValue: Mutate = (doc, pages) => {
  const kept = textField(doc, 'kept', 'Dana');
  const widget = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 90, 20] }));
  const removed = doc.context.register(doc.context.obj({ FT: 'Tx', T: PDFString.of('removed'), V: doc.context.register(PDFString.of(SECRET)), Kids: [widget] }));
  doc.context.lookup(widget, PDFDict).set(N('Parent'), removed);
  const parent = doc.context.register(doc.context.obj({ T: PDFString.of('person'), Kids: [removed, kept] }));
  for (const ref of [kept, removed]) doc.context.lookup(ref, PDFDict).set(N('Parent'), parent);
  setAnnots(doc, pages[0]!, [kept]);
  setAnnots(doc, pages[1]!, [widget]);
  setForm(doc, [parent]);
};
/** Every page naming one resource list, which holds a form only the removed page draws. */
const sharedResources: Mutate = (doc, pages) => {
  const stamp = doc.context.register(doc.context.stream(`BT (${SECRET}) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9] }));
  const fonts = pages[0]!.node.Resources()!.get(N('Font')) as PDFObject;
  const shared = doc.context.register(doc.context.obj({ Font: fonts, XObject: { Stamp: stamp } }));
  for (const page of pages) page.node.set(N('Resources'), shared);
};

describe.each(tools)('%s: a page that was taken out', (_name, run) => {
  it.each([['a link', linked], ['a form', form], ['a field value of its own', indirectValue], ['a shared resource list', sharedResources]])('is not in the saved file when %s leads to it', async (_how, mutate) => {
    const file = await source(mutate);
    expect(holdsSecret(await load(file))).toBe(true);
    const saved = await load(await run(file));
    expect(saved.getPageCount()).toBe(2);
    expect(holdsSecret(saved)).toBe(false);
  });

  it('leaves a link to a kept page working, and the link to the removed page leading nowhere', async () => {
    const saved = await load(await run(await source(linked)));
    const [gone, kept] = annots(saved, 0);
    expect(gone!.has(N('Dest'))).toBe(false);
    expect(kept!.lookup(N('Dest'), PDFArray).get(0)).toBe(saved.getPage(1).ref);
  });
});

describe('a form on a kept page', () => {
  const fieldNames = (doc: PDFDocument) => doc.getForm().getFields().map((field) => field.getName());

  it.each(tools.filter(([name]) => name !== 'Merge'))('%s: stays fillable, with what was typed', async (_name, run) => {
    const saved = await load(await run(await source(form)));
    expect(fieldNames(saved)).toEqual(['person.kept']);
    expect(saved.getForm().getTextField('person.kept').getText()).toBe('Dana');
  });

  /** One radio group with a button on page 1 and one on page 2; `picked` is the page whose button is on. */
  const radio = (picked: 0 | 1): Mutate => (doc, pages) => {
    const group = doc.context.nextRef();
    const buttons = [0, 1].map((i) =>
      doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Widget', Parent: group, Rect: [0, 0, 9, 9], AS: i === picked ? `Pick${i}` : 'Off' })));
    doc.context.assign(group, doc.context.obj({ FT: 'Btn', Ff: 32768, T: PDFString.of('choice'), V: `Pick${picked}`, Kids: buttons }));
    buttons.forEach((ref, i) => setAnnots(doc, pages[i]!, [ref]));
    setForm(doc, [group]);
  };
  const pick = (doc: PDFDocument) => {
    const button = annots(doc, 0)[0]!;
    return [button.get(N('AS')), button.lookup(N('Parent'), PDFDict).get(N('V'))].map(String);
  };

  it.each(tools)('%s: a pick shown on the kept page stays', async (_name, run) => {
    expect(pick(await load(await run(await source(radio(0)))))).toEqual(['/Pick0', '/Pick0']);
  });

  it.each(tools)('%s: a pick made on the removed page goes with it', async (_name, run) => {
    expect(pick(await load(await run(await source(radio(1)))))).toEqual(['/Off', '/Off']);
  });
});

it.each(tools)('%s: the labels of a radio group stay with their buttons', async (_name, run) => {
  const saved = await load(await run(await source((doc, pages) => {
    const group = doc.context.nextRef();
    // The removed page's button comes first, so its label would be read as the kept button's.
    const buttons = [1, 0].map((page, i) => {
      const ref = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Widget', Parent: group, Rect: [0, 0, 9, 9], AS: i === 1 ? '1' : 'Off' }));
      setAnnots(doc, pages[page]!, [ref]);
      return ref;
    });
    doc.context.assign(group, doc.context.obj({ FT: 'Btn', Ff: 32768, T: PDFString.of('choice'), V: '1', Kids: buttons, Opt: [PDFString.of(SECRET), PDFString.of('Kept')] }));
    setForm(doc, [group]);
  })));
  expect(holdsSecret(saved)).toBe(false);
  expect(String(annots(saved, 0)[0]!.lookup(N('Parent'), PDFDict).lookup(N('Opt')))).toBe('[ (Kept) ]');
});

it('Merge: a photo keeps its picture', async () => {
  const photo = new File([JPEG], 'photo.jpg', { type: 'image/jpeg' });
  const saved = await load(await mergePdfs([photo, await source(linked)], {}, undefined, undefined));
  expect(saved.getPage(0).node.Resources()!.lookup(N('XObject'), PDFDict).keys()).toHaveLength(1);
});

it('Split, one file per page: no file holds another page', async () => {
  const files = await splitPdf(await source(linked), { pageNumbers: [1, 3], mode: 'separate' } as never);
  expect(files).toHaveLength(2);
  for (const { blob } of files) expect(holdsSecret(await load(blob))).toBe(false);
});

it('Edit Pages: a link follows its page when pages change order', async () => {
  const saved = await load(await editPages(await source(linked), { pageOrder: [3, 2, 1] } as never, undefined, undefined));
  expect(annots(saved, 2)[1]!.lookup(N('Dest'), PDFArray).get(0)).toBe(saved.getPage(0).ref);
});
