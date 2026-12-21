// PDK-180: a filled form keeps its values and stays fillable on the pages
// Redact keeps, and nothing of a covered page's fields comes back with it.
// `assemble` is the whole export after the canvas work; pdf.js (legacy build,
// in Node) draws the kept page the way a viewer would.
import { describe, it, expect, beforeAll } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream, PDFString, decodePDFRawStream } from '@cantoo/pdf-lib';
import { pointAtLegacyWorker } from '../../../test/support/realPdfjs.ts';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { assemble } from './redact.js';
import { readSavedStructure } from './check/savedStructure.ts';
import { hasStructureFinding } from './check/checkCopy.ts';
import { removePlaces } from './check/removePlaces.ts';

beforeAll(() => {
  pointAtLegacyWorker(pdfjs);
});

const JPEG = Uint8Array.from(Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
));
const SECRET = 'SECRET_IN_THE_COVERED_FIELD';
const TYPED = 'TYPED ON THE KEPT PAGE';
const N = PDFName.of;

/** `secret` in the bytes as written, or in any stream once decoded. */
function holdsSecret(bytes, doc, secret = SECRET) {
  if (Buffer.from(bytes).toString('latin1').includes(secret)) return true;
  return doc.context.enumerateIndirectObjects().some(([, o]) => {
    if (!(o instanceof PDFStream)) return false;
    try { return Buffer.from(decodePDFRawStream(o).decode()).toString('latin1').includes(secret); } catch { return false; } // expected: an image codec
  });
}

const font = (ctx, name) => ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: name, Encoding: 'WinAnsiEncoding' }));

/**
 * Two pages, each with one text field filled with its value only (no
 * appearance, `NeedAppearances` on), the way some generators and scripts fill
 * a form. Page 0 shows `kept`, page 1 shows `secret`, each in its own /DR font.
 * `mutate` changes the source before it is saved; `covered` pages are saved as pictures.
 */
async function build(mutate = () => {}, covered = [1]) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const pages = [doc.addPage([300, 300]), doc.addPage([300, 300])];
  const field = (page, name, value, fontName) => {
    const ref = ctx.register(ctx.obj({
      Type: 'Annot', Subtype: 'Widget', FT: 'Tx', F: 4, T: PDFString.of(name), V: PDFString.of(value),
      DA: PDFString.of(`/${fontName} 12 Tf 0 g`), Rect: [20, 140, 280, 170], P: page.ref,
    }));
    page.node.set(N('Annots'), ctx.obj([ref]));
    return ref;
  };
  const kept = field(pages[0], 'kept', TYPED, 'Helv');
  const secret = field(pages[1], 'secret', SECRET, 'Covr');
  const form = ctx.obj({
    Fields: [kept, secret],
    DA: PDFString.of('/Helv 0 Tf 0 g'),
    DR: { Font: { Helv: font(ctx, 'Helvetica'), Covr: font(ctx, 'Courier') } },
    NeedAppearances: true,
  });
  doc.catalog.set(N('AcroForm'), form);
  mutate(doc, { pages, kept, secret, form });
  const sourceBytes = new Uint8Array(await doc.save({ useObjectStreams: false }));
  const source = await PDFDocument.load(sourceBytes, { updateMetadata: false });
  const out = new Uint8Array(await assemble(source, new Map(covered.map((i) => [i, { jpeg: JPEG, width: 300, height: 300 }]))));
  const loaded = await PDFDocument.load(out, { updateMetadata: false });
  return { source, sourceBytes, out, loaded };
}

/** The text pdf.js draws on a page, form appearances included (a viewer with forms drawn as-is). */
async function drawnText(bytes, pageNumber) {
  const task = pdfjs.getDocument({ data: bytes.slice(0), wasmUrl: PDFJS_WASM_URL, isEvalSupported: false });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(pageNumber);
    const { fnArray, argsArray } = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.ENABLE });
    return fnArray
      .map((fn, i) => (fn === pdfjs.OPS.showText ? argsArray[i][0].map((glyph) => glyph?.unicode ?? '').join('') : ''))
      .join('');
  } finally {
    await task.destroy();
  }
}

const formOf = (doc) => doc.context.lookup(doc.catalog.get(N('AcroForm')));
const fieldNames = (doc) => doc.getForm().getFields().map((f) => f.getName()).sort();

describe('assemble: a filled form on the kept pages (PDK-180)', () => {
  it('draws a value-only fill on the kept page, as the source does', async () => {
    const { sourceBytes, out } = await build();
    // Non-vacuity: pdf.js draws the typed value from the source's form.
    expect(await drawnText(sourceBytes, 1)).toContain(TYPED);
    expect(await drawnText(out, 1)).toContain(TYPED);
  });

  it('keeps the kept page\'s field fillable, and only that field', async () => {
    const { out } = await build();
    const reopened = await PDFDocument.load(out, { updateMetadata: false });
    expect(fieldNames(reopened)).toEqual(['kept']);
    const field = reopened.getForm().getTextField('kept');
    expect(field.getText()).toBe(TYPED);
    field.setText('changed');
    expect(field.getText()).toBe('changed');
  });

  it('carries the form\'s defaults and only the /DR fonts a kept field names', async () => {
    const { loaded } = await build();
    const form = formOf(loaded);
    expect(form.get(N('NeedAppearances')).asBoolean()).toBe(true);
    expect(form.lookup(N('DA'), PDFString).decodeText()).toBe('/Helv 0 Tf 0 g');
    expect(form.lookup(N('DR'), PDFDict).lookup(N('Font'), PDFDict).keys().map((k) => k.decodeText())).toEqual(['Helv']);
  });

  it('keeps a form whole when no page was saved as a picture (Delete only)', async () => {
    const { loaded } = await build(() => {}, []);
    expect(fieldNames(loaded)).toEqual(['kept', 'secret']);
    expect(formOf(loaded).lookup(N('DR'), PDFDict).lookup(N('Font'), PDFDict).keys().map((k) => k.decodeText()).sort()).toEqual(['Covr', 'Helv']);
  });

  it('a value-only fill on a kept page is still taken out by Remove it', async () => {
    const { source } = await build();
    const out = await assemble(source, new Map([[1, { jpeg: JPEG, width: 300, height: 300 }]]), {
      finish: (doc) => removePlaces(doc, [{ kind: 'field', text: TYPED, pageIndex: 0 }]),
    });
    expect(Buffer.from(out).toString('latin1')).not.toContain(TYPED);
    expect(await drawnText(new Uint8Array(out), 1)).not.toContain(TYPED);
  });
});

describe('assemble: nothing of a covered page\'s fields comes back with the form (PDK-180)', () => {
  function expectClean({ source, sourceBytes, out, loaded }) {
    expect(holdsSecret(sourceBytes, source)).toBe(true); // non-vacuity
    expect(holdsSecret(out, loaded)).toBe(false);
    expect(fieldNames(loaded)).toEqual(['kept']);
    expect(hasStructureFinding(readSavedStructure(loaded, [1]))).toBe(false);
  }

  it('leaves the covered page\'s field, its value and its font behind', async () => {
    expectClean(await build());
  });

  it('leaves behind a field with no widget at all, and a sub-field with none under a kept field', async () => {
    expectClean(await build((doc, { kept, form }) => {
      const ctx = doc.context;
      const hidden = ctx.register(ctx.obj({ FT: 'Tx', T: PDFString.of('hidden'), V: PDFString.of(SECRET) }));
      form.lookup(N('Fields'), PDFArray).push(hidden);
      // `kept` becomes a parent: its widget moves to a kid, beside a kid with no widget.
      const keptDict = ctx.lookup(kept);
      const widget = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', F: 4, Rect: [20, 140, 280, 170], P: keptDict.get(N('P')), Parent: kept }));
      const data = ctx.register(ctx.obj({ FT: 'Tx', T: PDFString.of('data'), V: PDFString.of(SECRET), Parent: kept }));
      for (const key of ['Type', 'Subtype', 'F', 'Rect', 'P']) keptDict.delete(N(key));
      keptDict.set(N('Kids'), ctx.obj([widget, data]));
      doc.getPage(0).node.set(N('Annots'), ctx.obj([widget]));
    }));
  });

  it('never carries the XFA form or the calculation order, which name every page\'s fields', async () => {
    const r = await build((doc, { secret, kept, form }) => {
      const ctx = doc.context;
      form.set(N('XFA'), ctx.register(ctx.stream(`<xfa:datasets><secret>${SECRET}</secret></xfa:datasets>`)));
      form.set(N('CO'), ctx.obj([secret, kept]));
    });
    expectClean(r);
    expect(formOf(r.loaded).has(N('XFA'))).toBe(false);
    expect(formOf(r.loaded).has(N('CO'))).toBe(false);
  });

  it('keeps a field two levels down by its kept widget, and drops its covered sibling and that sibling\'s font', async () => {
    const r = await build((doc, { kept, secret, form }) => {
      const ctx = doc.context;
      const [top, middle] = [ctx.nextRef(), ctx.nextRef()];
      ctx.assign(top, ctx.obj({ T: PDFString.of('top'), Kids: [middle] }));
      ctx.assign(middle, ctx.obj({ T: PDFString.of('middle'), Parent: top, Kids: [kept, secret] }));
      for (const ref of [kept, secret]) ctx.lookup(ref).set(N('Parent'), middle);
      form.set(N('Fields'), ctx.obj([top]));
    });
    expect(holdsSecret(r.sourceBytes, r.source)).toBe(true);
    expect(holdsSecret(r.out, r.loaded)).toBe(false);
    expect(fieldNames(r.loaded)).toEqual(['top.middle.kept']);
    expect(formOf(r.loaded).lookup(N('DR'), PDFDict).lookup(N('Font'), PDFDict).keys().map((k) => k.decodeText())).toEqual(['Helv']);
    expect(readSavedStructure(r.loaded, [1]).unshownFormParts).toEqual([]);
  });

  it('keeps a widget both a covered and a kept page list, since the kept page shows it', async () => {
    const r = await build((doc, { kept, secret, pages }) => {
      doc.context.lookup(secret).set(N('V'), PDFString.of('shown on both'));
      pages[1].node.set(N('Annots'), doc.context.obj([secret, kept]));
      pages[0].node.set(N('Annots'), doc.context.obj([kept, secret]));
    });
    expect(fieldNames(r.loaded)).toEqual(['kept', 'secret']);
    expect(hasStructureFinding(readSavedStructure(r.loaded, [1]))).toBe(false);
  });
});

describe('readSavedStructure: a form that brings back a covered page\'s field (PDK-180)', () => {
  /** The export, then `put` changes it the way a wrong copy would, and it is read again. */
  async function tampered(put) {
    const { loaded } = await build();
    put(loaded, formOf(loaded));
    return PDFDocument.load(await loaded.save({ useObjectStreams: false }), { updateMetadata: false });
  }

  it('finds nothing in a form Redact carried', async () => {
    const { loaded } = await build();
    expect(readSavedStructure(loaded, [1]).unshownFormParts).toEqual([]);
  });

  it('flags a field no kept page shows', async () => {
    const doc = await tampered((d, form) => {
      const ctx = d.context;
      const widget = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('back'), V: PDFString.of(SECRET), Rect: [0, 0, 9, 9] }));
      form.lookup(N('Fields'), PDFArray).push(widget);
    });
    const structure = readSavedStructure(doc, [1]);
    expect(structure.unshownFormParts).toEqual(['field']);
    expect(hasStructureFinding(structure)).toBe(true);
  });

  it('flags a /DR entry no field draws, and an XFA form', async () => {
    const doc = await tampered((d, form) => {
      const ctx = d.context;
      form.lookup(N('DR'), PDFDict).lookup(N('Font'), PDFDict).set(N('Covr'), font(ctx, 'Courier'));
      form.set(N('XFA'), ctx.register(ctx.stream('<xfa/>')));
    });
    expect(readSavedStructure(doc, [1]).unshownFormParts).toEqual(['DR/Font/Covr', 'XFA']);
  });

  it('reads the form only when some page was saved as a picture', async () => {
    const { loaded } = await build(() => {}, []);
    expect(readSavedStructure(loaded, []).unshownFormParts).toEqual([]);
  });
});

// A pick made on a covered page, in a button group that also has a widget on a kept page.
const COVERED_PICK = 'SECRET_PICK_ON_COVERED';
const COVERED_LABEL = 'SECRET_LABEL_ON_COVERED';
const RADIO = 1 << 15;

/**
 * A radio group `choice` with widget `Kept` on page 0 and `COVERED_PICK` on
 * page 1, each drawn, labelled by /Opt. `picked` is the group's /V and /DV.
 * `listed` false leaves it out of the form's /Fields; `flags` 0 makes it check boxes.
 */
function buttonGroup(picked, { listed = true, flags = RADIO, bothKept = false } = {}) {
  return (doc, { pages, form }) => {
    const ctx = doc.context;
    const look = () => ctx.register(ctx.flateStream('0 0 9 9 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9] }));
    const group = ctx.nextRef();
    const widget = (page, state) => {
      const ref = ctx.register(ctx.obj({
        Type: 'Annot', Subtype: 'Widget', F: 4, Rect: [20, 20, 29, 29], P: page.ref, Parent: group,
        AP: { N: { [state]: look(), Off: look() } }, AS: state === picked ? state : 'Off',
      }));
      page.node.lookup(N('Annots'), PDFArray).push(ref);
      return ref;
    };
    const kids = [widget(pages[0], 'Kept'), widget(pages[bothKept ? 0 : 1], COVERED_PICK)];
    ctx.assign(group, ctx.obj({
      FT: 'Btn', Ff: flags, T: PDFString.of('choice'), V: picked, DV: picked, Kids: kids,
      Opt: [PDFString.of('Kept label'), PDFString.of(COVERED_LABEL)],
    }));
    if (listed) form.lookup(N('Fields'), PDFArray).push(group);
  };
}

const groupOf = (doc) => doc.context.enumerateIndirectObjects().map(([, o]) => o)
  .find((o) => o instanceof PDFDict && o.get(N('T')) instanceof PDFString && o.get(N('T')).decodeText() === 'choice');
const keptWidget = (doc) => doc.getPage(0).node.lookup(N('Annots'), PDFArray).asArray().map((ref) => doc.context.lookup(ref)).find((a) => a.has(N('Parent')));

describe('assemble: a button group with widgets on a covered and a kept page loses its pick (PDK-180)', () => {
  it.each([
    ['a radio pick made on the covered page', 'SECRET_PICK_ON_COVERED', {}],
    ['a pick made on the kept page', 'Kept', {}],
    ['a group outside the form\'s /Fields', 'SECRET_PICK_ON_COVERED', { listed: false }],
    ['check boxes sharing one name', 'SECRET_PICK_ON_COVERED', { flags: 0 }],
  ])('says nothing of %s', async (_label, picked, options) => {
    const r = await build(buttonGroup(N(picked), options));
    expect(holdsSecret(r.sourceBytes, r.source, COVERED_PICK)).toBe(true); // non-vacuity
    expect(holdsSecret(r.out, r.loaded, COVERED_PICK)).toBe(false);
    expect(holdsSecret(r.out, r.loaded, COVERED_LABEL)).toBe(false);
    const group = groupOf(r.loaded);
    expect([group.get(N('V')), group.get(N('DV')), keptWidget(r.loaded).get(N('AS'))]).toEqual([N('Off'), N('Off'), N('Off')]);
    expect(readSavedStructure(r.loaded, [1]).unshownFormParts).toEqual([]);
  });

  it('leaves the kept radio button drawn, unticked and tickable in pdf.js', async () => {
    const r = await build(buttonGroup(N('Kept')));
    const task = pdfjs.getDocument({ data: r.out.slice(0), wasmUrl: PDFJS_WASM_URL, isEvalSupported: false });
    const doc = await task.promise;
    try {
      const radios = (await (await doc.getPage(1)).getAnnotations()).filter((a) => a.radioButton);
      expect(radios.map(({ buttonValue, fieldValue, readOnly }) => ({ buttonValue, fieldValue, readOnly })))
        .toEqual([{ buttonValue: 'Kept', fieldValue: 'Off', readOnly: false }]);
    } finally {
      await task.destroy();
    }
  });

  it('leaves a group with no widget on a covered page as it came', async () => {
    const r = await build(buttonGroup(N('Kept'), { bothKept: true }));
    const group = groupOf(r.loaded);
    expect(group.get(N('V'))).toBe(N('Kept'));
    expect(group.lookup(N('Opt'), PDFArray).size()).toBe(2);
  });

  // The usual shape of government forms: every field under one container, each check box a field of its own.
  it('leaves kept check boxes alone that share only a container with a covered one', async () => {
    const r = await build((doc, { pages, form }) => {
      const ctx = doc.context;
      const container = ctx.nextRef();
      const box = (page, name) => {
        const ref = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', F: 4, Rect: [20, 20, 29, 29], P: page.ref, Parent: container, FT: 'Btn', T: PDFString.of(name), V: 'Yes', AS: 'Yes' }));
        page.node.lookup(N('Annots'), PDFArray).push(ref);
        return ref;
      };
      ctx.assign(container, ctx.obj({ T: PDFString.of('topmostSubform[0]'), Kids: [box(pages[1], 'gone'), box(pages[0], 'tick')] }));
      form.lookup(N('Fields'), PDFArray).push(container);
    });
    const tick = r.loaded.getForm().getFields().find((f) => f.getName().endsWith('tick')).acroField.dict;
    expect([tick.get(N('V')), tick.get(N('AS'))]).toEqual([N('Yes'), N('Yes')]);
  });
});
