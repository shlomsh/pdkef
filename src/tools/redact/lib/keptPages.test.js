// PDK-176: a kept page's links, beads and form widgets must not carry a covered
// page's original objects into the saved file. `assemble` is the whole export
// after the canvas work, so these run in Node on the real thing.
import { describe, it, expect } from 'vitest';
import { PDFArray, PDFDocument, PDFDict, PDFName, PDFNull, PDFRef, PDFStream, PDFString, StandardFonts, decodePDFRawStream } from '@cantoo/pdf-lib';
import { assemble } from './redact.js';
import { copyKeptPages } from '#editor/adapters/pdf/keptPages.ts';

const JPEG = Uint8Array.from(Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
));
const SECRET = 'SECRET_PAGE_ONE_TEXT';
const N = PDFName.of;

const pageObjects = (doc) =>
  doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFDict && o.get(N('Type')) === N('Page'));

/** Every way the secret can sit in the bytes: plain, or in a decoded stream as written or hex-encoded (drawText writes hex). */
function holdsSecret(bytes, doc) {
  const hex = Buffer.from(SECRET).toString('hex');
  if (Buffer.from(bytes).toString('latin1').includes(SECRET)) return true;
  return doc.context.enumerateIndirectObjects().some(([, o]) => {
    if (!(o instanceof PDFStream)) return false;
    let text;
    try { text = Buffer.from(decodePDFRawStream(o).decode()).toString('latin1'); } catch { return false; } // expected: an image codec
    return text.includes(SECRET) || text.toLowerCase().includes(hex);
  });
}

/**
 * Three 300pt pages: 0 shows the secret, 1 "page two", 2 "page three".
 * `mutate` adds links and the like; `covered` are the page indexes saved as pictures.
 */
async function build(mutate, covered = [0]) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = ['', 'page two', 'page three'].map((text, i) => {
    const page = doc.addPage([300, 300]);
    page.drawText(i === 0 ? SECRET : text, { x: 20, y: 150, size: 12, font });
    return page;
  });
  mutate(doc, pages);
  const sourceBytes = new Uint8Array(await doc.save({ useObjectStreams: false }));
  const source = await PDFDocument.load(sourceBytes, { updateMetadata: false });
  const out = new Uint8Array(await assemble(source, new Map(covered.map((i) => [i, { jpeg: JPEG, width: 300, height: 300 }]))));
  const loaded = await PDFDocument.load(out, { updateMetadata: false });
  return { source, sourceBytes, out, loaded };
}

const annots = (doc, page) => {
  const list = doc.context.lookup(page.node.get(N('Annots')));
  return list instanceof PDFArray ? list.asArray().map((a) => doc.context.lookup(a)) : [];
};
const link = (ctx, entries) => ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50], ...entries }));
const setAnnots = (doc, page, refs) => page.node.set(N('Annots'), doc.context.obj(refs));

function expectClean({ source, sourceBytes, out, loaded }) {
  // Non-vacuity: the source does hold the secret, in the form the check looks for.
  expect(holdsSecret(sourceBytes, source)).toBe(true);
  expect(holdsSecret(out, loaded)).toBe(false);
  expect(pageObjects(loaded)).toHaveLength(loaded.getPageCount());
}

describe('assemble: a kept page pointing at a covered page (PDK-176)', () => {
  it('a link by /Dest leaves no trace of the covered page and lands on its picture', async () => {
    const r = await build((doc, [p1, p2]) => setAnnots(doc, p2, [link(doc.context, { Dest: [p1.ref, 'Fit'] })]));
    expectClean(r);
    const [kept] = annots(r.loaded, r.loaded.getPage(1));
    const dest = r.loaded.context.lookup(kept.get(N('Dest')));
    expect(dest.get(0)).toBe(r.loaded.getPage(0).ref);
  });

  it('a link by /A GoTo leaves no trace of the covered page and lands on its picture', async () => {
    const r = await build((doc, [p1, p2]) => setAnnots(doc, p2, [link(doc.context, { A: { S: 'GoTo', D: [p1.ref, 'Fit'] } })]));
    expectClean(r);
    const [kept] = annots(r.loaded, r.loaded.getPage(1));
    const action = r.loaded.context.lookup(kept.get(N('A')));
    expect(r.loaded.context.lookup(action.get(N('D'))).get(0)).toBe(r.loaded.getPage(0).ref);
  });

  it('a bead on a kept page whose /P is a covered page leaves no trace of it', async () => {
    const r = await build((doc, [p1, p2]) => {
      const ctx = doc.context;
      p2.node.set(N('B'), ctx.obj([ctx.register(ctx.obj({ Type: 'Bead', P: p1.ref }))]));
    });
    expectClean(r);
  });

  it('a form field with a widget on the covered page and one on a kept page keeps only the kept widget', async () => {
    const r = await build((doc, [p1, p2]) => {
      const ctx = doc.context;
      const look = (text) => ctx.register(ctx.flateStream(`BT /F1 10 Tf (${text}) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 50, 50] }));
      const field = ctx.nextRef();
      const onCovered = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 50, 50], P: p1.ref, Parent: field, AP: { N: look(SECRET) } }));
      const onKept = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 50, 50], P: p2.ref, Parent: field, AP: { N: look('shown') } }));
      ctx.assign(field, ctx.obj({ FT: 'Tx', T: PDFString.of('name'), Kids: [onCovered, onKept] }));
      setAnnots(doc, p1, [onCovered]);
      setAnnots(doc, p2, [onKept]);
      doc.catalog.set(N('AcroForm'), ctx.obj({ Fields: [field] }));
    });
    expectClean(r);
    const [widget] = annots(r.loaded, r.loaded.getPage(1));
    expect(widget.get(N('P'))).toBe(r.loaded.getPage(1).ref);
    const field = r.loaded.context.lookup(widget.get(N('Parent')));
    const kids = r.loaded.context.lookup(field.get(N('Kids'))).asArray();
    expect(kids).toHaveLength(1);
    expect(r.loaded.context.lookup(kids[0])).toBe(widget);
  });

  it('a sub-field whose only widget is on the covered page leaves with it, value and all', async () => {
    const r = await build((doc, [p1, p2]) => {
      const ctx = doc.context;
      const parent = ctx.nextRef();
      const secretField = ctx.nextRef();
      const keptField = ctx.nextRef();
      const onCovered = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 50, 50], P: p1.ref, Parent: secretField }));
      const onKept = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 50, 50], P: p2.ref, Parent: keptField }));
      ctx.assign(secretField, ctx.obj({ FT: 'Tx', T: PDFString.of('first'), V: PDFString.of(SECRET), Parent: parent, Kids: [onCovered] }));
      ctx.assign(keptField, ctx.obj({ FT: 'Tx', T: PDFString.of('last'), V: PDFString.of('shown'), Parent: parent, Kids: [onKept] }));
      ctx.assign(parent, ctx.obj({ T: PDFString.of('name'), Kids: [secretField, keptField] }));
      setAnnots(doc, p1, [onCovered]);
      setAnnots(doc, p2, [onKept]);
      doc.catalog.set(N('AcroForm'), ctx.obj({ Fields: [parent] }));
    });
    expectClean(r);
    const [widget] = annots(r.loaded, r.loaded.getPage(1));
    const field = r.loaded.context.lookup(widget.get(N('Parent')));
    expect(field.get(N('V')).decodeText()).toBe('shown');
    const parent = r.loaded.context.lookup(field.get(N('Parent')));
    expect(r.loaded.context.lookup(parent.get(N('Kids'))).asArray()).toEqual([widget.get(N('Parent'))]);
  });

  it('a field dropped while its parent was being copied leaves no dangling kid (a kept widget its field does not list)', async () => {
    const r = await build((doc, [p1, p2]) => {
      const ctx = doc.context;
      const [parent, sub, other] = [ctx.nextRef(), ctx.nextRef(), ctx.nextRef()];
      const onCovered = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 50, 50], P: p1.ref, Parent: sub }));
      const unlisted = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 50, 50], P: p2.ref, Parent: sub }));
      const onKept = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [60, 0, 90, 50], P: p2.ref, Parent: other }));
      ctx.assign(sub, ctx.obj({ FT: 'Tx', T: PDFString.of('first'), V: PDFString.of(SECRET), Parent: parent, Kids: [onCovered] }));
      ctx.assign(other, ctx.obj({ FT: 'Tx', T: PDFString.of('last'), Parent: parent, Kids: [onKept] }));
      ctx.assign(parent, ctx.obj({ T: PDFString.of('name'), Kids: [sub, other] }));
      setAnnots(doc, p1, [onCovered]);
      setAnnots(doc, p2, [unlisted, onKept]);
    });
    expectClean(r);
    for (const [, obj] of r.loaded.context.enumerateIndirectObjects()) {
      const refs = [];
      const stack = [obj instanceof PDFStream ? obj.dict : obj];
      while (stack.length) {
        const value = stack.pop();
        if (value instanceof PDFRef) refs.push(value);
        else if (value instanceof PDFDict) stack.push(...value.values());
        else if (value instanceof PDFArray) stack.push(...value.asArray());
      }
      for (const ref of refs) expect(r.loaded.context.lookup(ref), `${ref} resolves`).toBeDefined();
    }
  });

  it('an annotation listed on both a covered and a kept page stays on the kept page', async () => {
    const r = await build((doc, [p1, p2, p3]) => {
      const shared = link(doc.context, { Dest: [p3.ref, 'Fit'] });
      setAnnots(doc, p1, [shared]);
      setAnnots(doc, p2, [shared]);
    });
    expectClean(r);
    const [kept] = annots(r.loaded, r.loaded.getPage(1));
    expect(r.loaded.context.lookup(kept.get(N('Dest'))).get(0)).toBe(r.loaded.getPage(2).ref);
  });

  it('keeps the page order with covered pages on both sides of the linking page', async () => {
    const r = await build((doc, [p1, p2, p3]) => {
      setAnnots(doc, p2, [link(doc.context, { Dest: [p1.ref, 'Fit'] }), link(doc.context, { Dest: [p3.ref, 'Fit'] })]);
    }, [0, 2]);
    expectClean(r);
    const pages = r.loaded.getPages();
    expect(pages).toHaveLength(3);
    const [toFirst, toLast] = annots(r.loaded, pages[1]);
    expect(r.loaded.context.lookup(toFirst.get(N('Dest'))).get(0)).toBe(pages[0].ref);
    expect(r.loaded.context.lookup(toLast.get(N('Dest'))).get(0)).toBe(pages[2].ref);
    // The middle page is the kept one, with its own text; the others are pictures.
    const contents = (page) => {
      const value = r.loaded.context.lookup(page.node.get(N('Contents')));
      const streams = value instanceof PDFArray ? value.asArray().map((ref) => r.loaded.context.lookup(ref)) : [value];
      return streams.map((s) => Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')).join('\n');
    };
    expect(contents(pages[1]).toLowerCase()).toContain(Buffer.from('page two').toString('hex'));
    for (const i of [0, 2]) expect(contents(pages[i])).toMatch(/\bDo\b/);
  });
});

describe('assemble: references between kept pages land on the kept pages', () => {
  it('a link from one kept page to another points at the real page, with no copy of it', async () => {
    const r = await build((doc, [, p2, p3]) => setAnnots(doc, p2, [link(doc.context, { Dest: [p3.ref, 'Fit'] })]));
    expectClean(r);
    const [kept] = annots(r.loaded, r.loaded.getPage(1));
    expect(r.loaded.context.lookup(kept.get(N('Dest'))).get(0)).toBe(r.loaded.getPage(2).ref);
  });

  it("a widget's /P is its own page, with no copy of it", async () => {
    const r = await build((doc, [, p2]) => {
      const ctx = doc.context;
      setAnnots(doc, p2, [ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 50, 50], P: p2.ref, FT: 'Tx', T: PDFString.of('f') }))]);
    });
    expectClean(r);
    const [widget] = annots(r.loaded, r.loaded.getPage(1));
    expect(widget.get(N('P'))).toBeInstanceOf(PDFRef);
    expect(widget.get(N('P'))).toBe(r.loaded.getPage(1).ref);
  });

  it('with no picture, copies every page in order, each page referring to itself', async () => {
    const r = await build((doc, [p1, p2, p3]) => setAnnots(doc, p2, [link(doc.context, { Dest: [p3.ref, 'Fit'] }), link(doc.context, { Dest: [p1.ref, 'Fit'] })]), [1]);
    const target = await PDFDocument.create({ updateMetadata: false });
    copyKeptPages(r.source, target, new Map());
    const pages = target.getPages();
    expect(pages).toHaveLength(3);
    expect(pageObjects(target)).toHaveLength(3);
    const [toLast, toFirst] = annots(target, pages[1]);
    expect(target.context.lookup(toLast.get(N('Dest'))).get(0)).toBe(pages[2].ref);
    expect(target.context.lookup(toFirst.get(N('Dest'))).get(0)).toBe(pages[0].ref);
  });

  it('moves what a kept page inherits from the page tree onto the page, and drops a link to a page outside the page list', async () => {
    const r = await build((doc, [, p2]) => {
      const ctx = doc.context;
      const pages = doc.catalog.Pages();
      pages.set(N('Rotate'), ctx.obj(90));
      const orphan = ctx.register(ctx.obj({ Type: 'Page', MediaBox: [0, 0, 9, 9], Contents: ctx.register(ctx.flateStream(`BT (${SECRET}) Tj ET`)) }));
      setAnnots(doc, p2, [link(doc.context, { Dest: [orphan, 'Fit'] })]);
    });
    expectClean(r);
    expect(r.loaded.getPage(1).node.get(N('Rotate')).asNumber()).toBe(90);
    // A destination with no page means nothing, so the /Dest entry leaves whole.
    const [orphanLink] = annots(r.loaded, r.loaded.getPage(1));
    expect(orphanLink.has(N('Dest'))).toBe(false);
  });

  it('turns a destination held by reference into the null object when its page is not in the page list, and keeps a structure GoTo', async () => {
    const r = await build((doc, [, p2]) => {
      const ctx = doc.context;
      const orphan = ctx.register(ctx.obj({ Type: 'Page', MediaBox: [0, 0, 9, 9] }));
      const held = ctx.register(ctx.obj([orphan, 'Fit']));
      setAnnots(doc, p2, [
        link(ctx, { Dest: held }),
        link(ctx, { A: { S: 'GoTo', SD: [ctx.register(ctx.obj({ Type: 'StructElem' })), 'Fit'] } }),
      ]);
    });
    expectClean(r);
    const [toOrphan, toStructure] = annots(r.loaded, r.loaded.getPage(1));
    expect(r.loaded.context.lookup(toOrphan.get(N('Dest')))).toBe(PDFNull);
    expect(toStructure.has(N('A'))).toBe(true);
  });

  it('leaves the source document as it was', async () => {
    const r = await build((doc, [p1, p2]) => setAnnots(doc, p2, [link(doc.context, { Dest: [p1.ref, 'Fit'] })]));
    const again = await PDFDocument.load(r.sourceBytes, { updateMetadata: false });
    expect(new Uint8Array(await r.source.save({ useObjectStreams: false }))).toEqual(new Uint8Array(await again.save({ useObjectStreams: false })));
  });
});
