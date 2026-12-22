// PDK-214: a Delete inside a form edits a copy of it. The original leaves the file too, wherever a list or
// another part of the PDF still names it, unless something still draws it.
import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFRef, PDFStream, PDFString, StandardFonts, decodePDFRawStream } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { deleteObjectsFromPdf, listDeletableObjects } from './deleteObjects.js';

const N = PDFName.of;
const SECRET = 'SECRET';
const SECRET_LINE = `BT /F1 12 Tf 10 100 Td (${SECRET}) Tj ET`;
const KEEP_LINE = 'BT /F1 12 Tf 10 50 Td (keep) Tj ET';

/** Draws one page (`/A Do`) unless `mutate` says otherwise; `mutate` sets the lists. */
async function build(mutate) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const { context: c } = doc;
  const page = doc.addPage([300, 300]);
  const Font = { F1: (await doc.embedFont(StandardFonts.Helvetica)).ref };
  const form = (content, Resources) => c.register(c.flateStream(content, {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 300], ...(Resources ? { Resources } : {}),
  }));
  const content = (text) => c.register(c.flateStream(text));
  const lists = (target, value) => target.node.set(N('Resources'), value);
  page.node.set(N('Contents'), content('/A Do'));
  await mutate({ doc, c, page, Font, form, content, lists });
  return doc.save({ useObjectStreams: false });
}

async function removeSecret(source) {
  const target = (await listDeletableObjects(source)).find((o) => o.pageIndex === 0);
  return new Uint8Array(await (await deleteObjectsFromPdf(source, [target])).arrayBuffer());
}

/** How many streams of the file still hold `text`, wherever they are listed. */
async function copiesOf(bytes, text) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return doc.context.enumerateIndirectObjects().filter(([, o]) => {
    if (!(o instanceof PDFStream)) return false;
    try { return Buffer.from(decodePDFRawStream(o).decode()).toString('latin1').includes(text); } catch { return false; } // expected: an image codec
  }).length;
}

/** The text each page shows. */
async function shown(bytes) {
  const task = pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: true });
  const pdf = await task.promise;
  const texts = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    texts.push(items.map((item) => item.str).join(' '));
  }
  await task.destroy();
  return texts;
}

/** Every reference in the file that points at nothing. */
async function danglingRefs(bytes) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const missing = [];
  const visit = (value) => {
    if (value instanceof PDFRef) { if (doc.context.lookup(value) === undefined) missing.push(value.tag); return; }
    const dict = value instanceof PDFStream ? value.dict : value;
    if (typeof dict?.entries === 'function') for (const [, entry] of dict.entries()) visit(entry);
    else if (typeof dict?.asArray === 'function') dict.asArray().forEach(visit);
  };
  for (const [, o] of doc.context.enumerateIndirectObjects()) visit(o);
  return missing;
}

/** An accessibility tree of these elements; gives back their refs. */
function tag(doc, ...elements) {
  const refs = elements.map((element) => doc.context.register(doc.context.obj({ S: 'P', ...element })));
  doc.catalog.set(N('StructTreeRoot'), doc.context.register(doc.context.obj({ Type: 'StructTreeRoot', K: refs })));
  return refs;
}

const TEXT = `${SECRET_LINE}\n${KEEP_LINE}`;
const CASES = {
  'a page and its form share one list': ({ c, page, Font, form, lists }) => {
    const shared = c.nextRef();
    c.assign(shared, c.obj({ Font, XObject: { A: form(TEXT, shared) } }));
    lists(page, shared);
  },
  'a page and nested forms share one list': ({ c, page, Font, form, lists }) => {
    const shared = c.nextRef();
    c.assign(shared, c.obj({ Font, XObject: { A: form('/C Do', shared), C: form(TEXT, shared) } }));
    lists(page, shared);
  },
  'the page lists the inner form too': ({ c, page, Font, form, lists }) => {
    const C = form(TEXT, c.obj({ Font }));
    lists(page, c.obj({ XObject: { A: form('/C Do', c.obj({ XObject: { C } })), C } }));
  },
  'a form with no list of its own': ({ c, page, Font, form, lists }) => {
    lists(page, c.obj({ Font, XObject: { A: form(TEXT) } }));
  },
  'nested forms with no list of their own': ({ c, page, Font, form, lists }) => {
    lists(page, c.obj({ Font, XObject: { A: form('/C Do'), C: form(TEXT) } }));
  },
  'three deep, and only the outer form has a list': ({ c, page, Font, form, lists }) => {
    const outer = form('/B Do', c.obj({ Font, XObject: { B: form('/C Do'), C: form(TEXT) } }));
    lists(page, c.obj({ XObject: { A: outer } }));
  },
  'another page has the same list and does not draw it': ({ doc, c, page, Font, form, content, lists }) => {
    const shared = c.register(c.obj({ Font, XObject: { A: form(TEXT, c.obj({ Font })) } }));
    const other = doc.addPage([300, 300]);
    other.node.set(N('Contents'), content(KEEP_LINE));
    for (const p of [page, other]) lists(p, shared);
  },
  'the page tree has the same list': ({ doc, c, page, Font, form, lists }) => {
    const shared = c.register(c.obj({ Font, XObject: { A: form(TEXT, c.obj({ Font })) } }));
    lists(page, shared);
    doc.catalog.Pages().set(N('Resources'), shared);
  },
  'the accessibility tree points at the form': ({ doc, c, page, Font, form, lists }) => {
    const A = form(TEXT, c.obj({ Font }));
    lists(page, c.obj({ XObject: { A } }));
    tag(doc, { K: { Type: 'MCR', Pg: page.ref, Stm: A, MCID: 0 } });
  },
  'a link leads to the form through the accessibility tree': ({ doc, c, page, Font, form, lists }) => {
    const A = form(TEXT, c.obj({ Font }));
    lists(page, c.obj({ XObject: { A } }));
    // A tag that names no page with a copy stays on the original, so only the link is left to decide.
    const [element] = tag(doc, { K: { Type: 'MCR', Pg: doc.catalog.get(N('Pages')), Stm: A, MCID: 0 } });
    const link = c.obj({ Type: 'Annot', Subtype: 'Link', Rect: [200, 200, 220, 220], A: { S: 'GoTo', D: [page.ref, 'Fit'], SD: [element, 'Fit'] } });
    page.node.set(N('Annots'), c.obj([c.register(link)]));
  },
  // A page a form's script could add later. Nobody sees it, so it must not hold what was deleted either.
  'a hidden template page draws it too': ({ doc, c, page, Font, form, content, lists }) => {
    const A = form(TEXT, c.obj({ Font }));
    lists(page, c.obj({ XObject: { A } }));
    const template = c.register(c.obj({ Type: 'Template', MediaBox: [0, 0, 300, 300], Contents: content('/A Do'), Resources: { XObject: { A } } }));
    doc.catalog.set(N('Names'), c.obj({ Templates: { Names: [PDFString.of('t'), template] } }));
  },
  'a list of names holds it': ({ doc, c, page, Font, form, lists }) => {
    const A = form(TEXT, c.obj({ Font }));
    lists(page, c.obj({ XObject: { A } }));
    doc.catalog.set(N('Names'), c.obj({ AP: { Names: [PDFString.of('a'), A] } }));
  },
};

describe('text deleted from a form is gone from the file', () => {
  for (const [name, mutate] of Object.entries(CASES)) {
    it(name, async () => {
      const source = await build(mutate);
      expect(await copiesOf(source, SECRET)).toBe(1);
      const out = await removeSecret(source);
      expect(await copiesOf(out, SECRET)).toBe(0);
      expect((await shown(out)).every((text) => text.trim() === 'keep')).toBe(true);
      expect(await danglingRefs(out)).toEqual([]);
    });
  }

  it('the text kept beside it still finds its font, two forms down', async () => {
    const source = await build(({ c, page, Font, form, lists }) => {
      lists(page, c.obj({ XObject: { A: form('/B Do', c.obj({ Font, XObject: { B: form(TEXT) } })) } }));
    });
    const doc = await PDFDocument.load(await removeSecret(source), { updateMetadata: false });
    const kept = doc.context.enumerateIndirectObjects().map(([, o]) => o).find((o) => (
      o instanceof PDFStream && o.dict.get(N('Subtype')) === N('Form') && Buffer.from(decodePDFRawStream(o).decode()).toString('latin1').includes('keep')
    ));
    const resources = doc.context.lookup(kept.dict.get(N('Resources')));
    expect(resources.lookup(N('Font')).get(N('F1'))).toBeInstanceOf(PDFRef);
  });
});

describe('the accessibility tree follows the edited copy', () => {
  const cases = {
    'a mark that names its page': (Pg, A) => ({ K: { Type: 'MCR', Pg, Stm: A, MCID: 0 } }),
    'a mark whose element names the page': (Pg, A) => ({ Pg, K: { Type: 'MCR', Stm: A, MCID: 0 } }),
    'an object in a list, whose element names the page': (Pg, A) => ({ Pg, K: [{ Type: 'OBJR', Obj: A }] }),
  };
  it.each(Object.entries(cases))('%s, whether or not the original stays for another page', async (_, element) => {
    const out = await removeSecret(await build(({ doc, c, page, Font, form, content, lists }) => {
      const A = form(TEXT, c.obj({ Font }));
      const other = doc.addPage([300, 300]);
      other.node.set(N('Contents'), content('/A Do'));
      for (const p of [page, other]) lists(p, c.obj({ XObject: { A } }));
      tag(doc, element(other.ref, A), element(page.ref, A));
    }));
    const doc = await PDFDocument.load(out, { updateMetadata: false });
    const named = doc.catalog.lookup(N('StructTreeRoot')).lookup(N('K')).asArray().map((ref) => {
      const kids = doc.context.lookup(ref).lookup(N('K'));
      const mark = kids.asArray?.()[0] ?? kids;
      return mark.get(N('Stm')) ?? mark.get(N('Obj'));
    });
    const drawnBy = doc.getPages().map(({ node }) => node.Resources().lookup(N('XObject')).get(N('A')));
    expect(named).toEqual([drawnBy[1], drawnBy[0]]);
    expect(drawnBy[0]).not.toBe(drawnBy[1]);
  });
});

describe('a form something still draws stays', () => {
  it('another page with the same list', async () => {
    const out = await removeSecret(await build(({ doc, c, page, Font, form, content, lists }) => {
      const shared = c.nextRef();
      c.assign(shared, c.obj({ Font, XObject: { A: form(TEXT, shared) } }));
      const other = doc.addPage([300, 300]);
      other.node.set(N('Contents'), content('/A Do'));
      for (const p of [page, other]) lists(p, shared);
    }));
    expect(await shown(out)).toEqual(['keep', expect.stringContaining(SECRET)]);
    expect(await copiesOf(out, SECRET)).toBe(1);
  });

  it('an annotation that draws it from a list of its own', async () => {
    const out = await removeSecret(await build(({ c, page, Font, form, lists }) => {
      const A = form(TEXT, c.obj({ Font }));
      lists(page, c.obj({ XObject: { A } }));
      const appearance = form('/A Do', c.obj({ XObject: { A } }));
      page.node.set(N('Annots'), c.obj([c.register(c.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [0, 0, 300, 300], AP: { N: appearance } }))]));
    }));
    expect(await copiesOf(out, SECRET)).toBe(1);
  });

  it('a page whose own content cannot be read keeps everything it lists', async () => {
    const out = await removeSecret(await build(({ doc, c, page, Font, form, lists }) => {
      const shared = c.register(c.obj({ Font, XObject: { A: form(TEXT, c.obj({ Font })) } }));
      const other = doc.addPage([300, 300]);
      other.node.set(N('Contents'), c.register(c.stream('/A Do', { Filter: 'Unknown' })));
      for (const p of [page, other]) lists(p, shared);
    }));
    expect(await copiesOf(out, SECRET)).toBe(1);
  });
});

describe('a picture deleted from a form is gone from the file', () => {
  const PIXEL = 'PIXELS-OF-THE-PICTURE';
  it('when the page and the form share one list', async () => {
    const source = await build(({ c, page, Font, form, lists }) => {
      const picture = c.register(c.flateStream(PIXEL, { Type: 'XObject', Subtype: 'Image', Width: 7, Height: 3, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
      const shared = c.nextRef();
      c.assign(shared, c.obj({ Font, XObject: { I: picture, A: form(`q 90 0 0 90 10 100 cm /I Do Q\n${KEEP_LINE}`, shared) } }));
      lists(page, shared);
    });
    const target = (await listDeletableObjects(source)).find((o) => o.imageRef);
    const out = new Uint8Array(await (await deleteObjectsFromPdf(source, [target])).arrayBuffer());
    expect(await copiesOf(source, PIXEL)).toBe(1);
    expect(await copiesOf(out, PIXEL)).toBe(0);
    expect(await shown(out)).toEqual(['keep']);
  });
});
