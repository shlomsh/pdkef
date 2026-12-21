// PDK-178: a kept page copied with a resource dictionary it shares with a
// covered page must not carry the covered page's pictures or forms into the
// saved file. `assemble` is the whole export after the canvas work.
import { describe, it, expect } from 'vitest';
import { PDFDict, PDFDocument, PDFName, PDFStream, decodePDFRawStream } from '@cantoo/pdf-lib';
import { assemble } from './redact.js';
import { readSavedStructure } from './check/savedStructure.ts';

const JPEG = Uint8Array.from(Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
));
const SECRET = 'SECRET_ON_THE_COVERED_PAGE';
const N = PDFName.of;

/** The secret in the bytes as written, or in any stream once decoded. */
function holdsSecret(bytes, doc) {
  if (Buffer.from(bytes).toString('latin1').includes(SECRET)) return true;
  return doc.context.enumerateIndirectObjects().some(([, o]) => {
    if (!(o instanceof PDFStream)) return false;
    try { return Buffer.from(decodePDFRawStream(o).decode()).toString('latin1').includes(SECRET); } catch { return false; } // expected: an image codec
  });
}

const image = (ctx, data) => ctx.register(ctx.stream(data, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
const form = (ctx, content, extra = {}) => ctx.register(ctx.flateStream(content, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], ...extra }));

/**
 * Three pages whose content is `contents[i]`; `mutate` sets their resources.
 * Page 0 is covered unless `covered` says otherwise.
 */
async function build(contents, mutate, covered = [0]) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const pages = contents.map((content) => {
    const page = doc.addPage([300, 300]);
    page.node.set(N('Contents'), ctx.register(ctx.flateStream(content)));
    page.node.delete(N('Resources'));
    return page;
  });
  mutate(doc, pages);
  const sourceBytes = new Uint8Array(await doc.save({ useObjectStreams: false }));
  const source = await PDFDocument.load(sourceBytes, { updateMetadata: false });
  const out = new Uint8Array(await assemble(source, new Map(covered.map((i) => [i, { jpeg: JPEG, width: 300, height: 300 }]))));
  const loaded = await PDFDocument.load(out, { updateMetadata: false });
  expect(holdsSecret(sourceBytes, source)).toBe(true); // non-vacuity
  return { source, out, loaded };
}

/** The names a saved page's resources list under a category. */
const listed = (doc, pageIndex, category = 'XObject') => {
  const dict = doc.context.lookup(doc.getPage(pageIndex).node.Resources()?.get(N(category)));
  return dict instanceof PDFDict ? dict.keys().map((k) => k.decodeText()).sort() : [];
};

function expectClean({ out, loaded }) {
  expect(holdsSecret(out, loaded)).toBe(false);
  expect(readSavedStructure(loaded, [0]).undrawnParts).toEqual([]);
}

describe('assemble: a kept page sharing resources with a covered page (PDK-178)', () => {
  it('the issue\'s repro: resources inherited from /Pages carry no covered page\'s form', async () => {
    const r = await build(['/Secret Do', '/Im1 Do', '/Im2 Do'], (doc) => {
      const ctx = doc.context;
      const secret = form(ctx, `BT (${SECRET}) Tj ET`);
      doc.catalog.Pages().set(N('Resources'), ctx.obj({ XObject: { Secret: secret, Im1: image(ctx, 'one'), Im2: image(ctx, 'two') } }));
    });
    expectClean(r);
    expect(listed(r.loaded, 1)).toEqual(['Im1']);
    expect(listed(r.loaded, 2)).toEqual(['Im2']);
  });

  it('a scanned file with one shared resource dictionary keeps each kept page\'s own scan', async () => {
    const r = await build(['q /Im0 Do Q', 'q /Im1 Do Q', 'q /Im2 Do Q'], (doc, pages) => {
      const ctx = doc.context;
      const shared = ctx.register(ctx.obj({ XObject: { Im0: image(ctx, SECRET), Im1: image(ctx, 'one'), Im2: image(ctx, 'two') }, ProcSet: ['PDF', 'ImageB'] }));
      for (const page of pages) page.node.set(N('Resources'), shared);
    });
    expectClean(r);
    expect(listed(r.loaded, 1)).toEqual(['Im1']);
    expect(listed(r.loaded, 2)).toEqual(['Im2']);
  });

  it('separate resource dictionaries sharing one /XObject dictionary', async () => {
    const r = await build(['/Im0 Do', '/Im1 Do', '/Im2 Do'], (doc, pages) => {
      const ctx = doc.context;
      const xobjects = ctx.register(ctx.obj({ Im0: image(ctx, SECRET), Im1: image(ctx, 'one'), Im2: image(ctx, 'two') }));
      for (const page of pages) page.node.set(N('Resources'), ctx.obj({ XObject: xobjects }));
    });
    expectClean(r);
    expect(listed(r.loaded, 1)).toEqual(['Im1']);
  });

  it('a form or an appearance on a kept page whose own resources are the shared dictionary', async () => {
    const r = await build(['/Im0 Do', '/Fm1 Do', ''], (doc, pages) => {
      const ctx = doc.context;
      const shared = ctx.register(ctx.obj({}));
      const fm1 = form(ctx, '/Im1 Do', { Resources: shared });
      const appearance = form(ctx, '/Im2 Do', { Resources: shared });
      ctx.lookup(shared).set(N('XObject'), ctx.obj({ Im0: image(ctx, SECRET), Im1: image(ctx, 'one'), Im2: image(ctx, 'two'), Fm1: fm1 }));
      for (const page of pages) page.node.set(N('Resources'), shared);
      const annot = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [0, 0, 9, 9], AP: { N: appearance } }));
      pages[2].node.set(N('Annots'), ctx.obj([annot]));
    });
    expectClean(r);
    expect(listed(r.loaded, 1)).toEqual(['Fm1']);
    expect(listed(r.loaded, 2)).toEqual([]);
    const fm1 = r.loaded.context.lookup(r.loaded.context.lookup(r.loaded.getPage(1).node.Resources().get(N('XObject'))).get(N('Fm1')));
    expect(r.loaded.context.lookup(fm1.dict.get(N('Resources'))).get(N('XObject')).keys().map(String)).toEqual(['/Im1']);
  });

  it('a form with no resources of its own keeps what it draws from the page', async () => {
    const r = await build(['/Im0 Do', '/Fm1 Do', '/Im2 Do'], (doc, pages) => {
      const ctx = doc.context;
      const shared = ctx.register(ctx.obj({ XObject: { Im0: image(ctx, SECRET), Im1: image(ctx, 'one'), Im2: image(ctx, 'two'), Fm1: form(ctx, '/Im1 Do') } }));
      for (const page of pages) page.node.set(N('Resources'), shared);
    });
    expectClean(r);
    expect(listed(r.loaded, 1)).toEqual(['Fm1', 'Im1']);
  });

  it('keeps every kind of resource a kept page uses, and drops the covered page\'s font', async () => {
    const r = await build(['BT /F0 9 Tf (x) Tj ET', 'BT /F1 9 Tf (x) Tj ET /GS1 gs /CS1 cs /P1 scn /Sh1 sh /T /MC1 BDC EMC', ''], (doc, pages) => {
      const ctx = doc.context;
      const font = (name) => ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: name }));
      const secretFont = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 1, 1], FontMatrix: [1, 0, 0, 1, 0, 0], CharProcs: { x: ctx.register(ctx.flateStream(`0 0 d0 BT (${SECRET}) Tj ET`)) }, Encoding: { Type: 'Encoding', Differences: [120, 'x'] }, FirstChar: 120, LastChar: 120, Widths: [1] }));
      const shared = ctx.register(ctx.obj({
        Font: { F0: secretFont, F1: font('Helvetica') },
        ExtGState: { GS1: ctx.obj({ CA: 1 }) },
        ColorSpace: { CS1: 'DeviceRGB', DefaultRGB: 'DeviceRGB' },
        Pattern: { P1: ctx.obj({ PatternType: 2, Shading: { ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [0, 0, 1, 1], Function: { FunctionType: 2, Domain: [0, 1], N: 1 } } }) },
        Shading: { Sh1: ctx.obj({ ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [0, 0, 1, 1], Function: { FunctionType: 2, Domain: [0, 1], N: 1 } }) },
        Properties: { MC1: ctx.obj({}) },
      }));
      for (const page of pages) page.node.set(N('Resources'), shared);
    });
    expectClean(r);
    expect(listed(r.loaded, 1, 'Font')).toEqual(['F1']);
    expect(listed(r.loaded, 1, 'ExtGState')).toEqual(['GS1']);
    expect(listed(r.loaded, 1, 'ColorSpace')).toEqual(['CS1', 'DefaultRGB']);
    expect(listed(r.loaded, 1, 'Pattern')).toEqual(['P1']);
    expect(listed(r.loaded, 1, 'Shading')).toEqual(['Sh1']);
    expect(listed(r.loaded, 1, 'Properties')).toEqual(['MC1']);
    expect(listed(r.loaded, 2, 'ColorSpace')).toEqual(['DefaultRGB']);
  });

  it('leaves the source document as it was', async () => {
    const { source } = await build(['/Im0 Do', '/Im1 Do', ''], (doc, pages) => {
      const ctx = doc.context;
      const shared = ctx.register(ctx.obj({ XObject: { Im0: image(ctx, SECRET), Im1: image(ctx, 'one') } }));
      for (const page of pages) page.node.set(N('Resources'), shared);
    });
    for (const page of [0, 1, 2]) expect(listed(source, page)).toEqual(['Im0', 'Im1']);
  });
});
