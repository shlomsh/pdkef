import { describe, expect, it } from 'vitest';
import * as lib from '@cantoo/pdf-lib';
import { repairPageParents } from './pdfPageTree';
import { openPdfDoc } from './openPdfDoc';

const { PDFDocument, PDFName, PDFNumber, PDFArray, PDFDict } = lib;
const PARENT = PDFName.of('Parent');

/** Two pages, MediaBox only on the /Pages root (200 x 300), so getSize() must climb /Parent. */
async function build(twoLevel = false) {
  const doc = await PDFDocument.create();
  doc.addPage();
  doc.addPage();
  const root = doc.catalog.lookup(PDFName.of('Pages'), PDFDict);
  root.set(PDFName.of('MediaBox'), doc.context.obj([0, 0, 200, 300]));
  const pages = doc.getPages();
  for (const p of pages) p.node.delete(PDFName.of('MediaBox'));
  if (twoLevel) {
    const rootRef = doc.catalog.get(PDFName.of('Pages')) as lib.PDFRef;
    const kids = root.lookup(PDFName.of('Kids'), PDFArray);
    const mid = doc.context.obj({ Type: 'Pages', Kids: [...kids.asArray()], Count: 2, Parent: rootRef });
    const midRef = doc.context.register(mid);
    for (const p of pages) p.node.set(PARENT, midRef);
    root.set(PDFName.of('Kids'), doc.context.obj([midRef]));
  }
  return { doc, root };
}

const corrupt = async (how: 'number' | 'self' | 'cycle') => {
  const { doc, root } = await build(how === 'cycle');
  const leaf = doc.getPages()[0];
  if (how === 'number') leaf.node.set(PARENT, PDFNumber.of(7));
  if (how === 'self') leaf.node.set(PARENT, leaf.ref);
  if (how === 'cycle') {
    const midRef = leaf.node.get(PARENT) as lib.PDFRef;
    root.set(PARENT, midRef); // root and mid now point at each other
  }
  return doc.save();
};

describe('repairPageParents (DEBT-82)', () => {
  it.each([
    ['A: /Parent is a number', 'number'],
    ['B: /Parent is the leaf itself', 'self'],
    ['C: root and a middle /Pages point at each other', 'cycle'],
  ] as const)('%s', async (_n, how) => {
    const bytes = await corrupt(how);
    const broken = await PDFDocument.load(bytes);
    expect(() => broken.getPages()[0].getSize()).toThrow();

    const { doc } = await openPdfDoc(bytes);
    expect(doc.getPages()[0].getSize()).toEqual({ width: 200, height: 300 });
    expect(doc.getPages()[1].getSize()).toEqual({ width: 200, height: 300 });
    expect((await doc.save()).length).toBeGreaterThan(0);
  });

  it('leaves a page listed under two /Pages nodes with the parent it names', async () => {
    const { doc, root } = await build();
    const rootRef = doc.catalog.get(PDFName.of('Pages')) as lib.PDFRef;
    const [first, second] = doc.getPages();
    const a = doc.context.register(doc.context.obj({ Type: 'Pages', Kids: [first.ref, second.ref], Count: 2, Parent: rootRef }));
    const b = doc.context.register(doc.context.obj({ Type: 'Pages', Kids: [first.ref], Count: 1, Parent: rootRef }));
    root.set(PDFName.of('Kids'), doc.context.obj([b, a])); // walked last-first, so a reaches the page first
    first.node.set(PARENT, b); // valid: b lists it
    second.node.set(PARENT, a);

    expect(repairPageParents(doc, lib)).toBe(0);
    expect(first.node.get(PARENT)).toBe(b);
  });

  it('returns 0 for bytes pdf-lib loads with no catalog at all', async () => {
    const doc = await PDFDocument.load(new TextEncoder().encode('%PDF-1.4 this is not a PDF'));
    expect(repairPageParents(doc, lib)).toBe(0);
  });

  it('changes nothing in a healthy file', async () => {
    for (const twoLevel of [false, true]) {
      const { doc } = await build(twoLevel);
      const loaded = await PDFDocument.load(await doc.save());
      expect(repairPageParents(loaded, lib)).toBe(0);
    }
  });

  it('returns 0 when the catalog has no page tree', async () => {
    const doc = await PDFDocument.create();
    doc.catalog.delete(PDFName.of('Pages'));
    expect(repairPageParents(doc, lib)).toBe(0);
  });
});
