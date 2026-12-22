// Text or a picture a PDF draws twice in one place is one thing to the person: one click removes every copy,
// from the preview page and from the saved file.
import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFRawStream, type PDFRef, StandardFonts, decodePDFRawStream } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildDeletePreviewPage, deleteObjectsFromPdf, listDeletableObjects, openPreviewSource } from './deleteObjects.js';

type Listed = Awaited<ReturnType<typeof listDeletableObjects>>[number];

const decoder = new TextDecoder();
const toHex = (text: string) => [...text].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');

async function streams(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc.context.enumerateIndirectObjects().flatMap(([, o]) => (o instanceof PDFRawStream ? [o] : []));
}

/** True when any stream still holds `word`, literally or as the hex string drawText writes. */
const hasCopy = async (bytes: Uint8Array, word: string) => (await streams(bytes)).some((stream) => {
  const content = decoder.decode(decodePDFRawStream(stream).decode());
  return content.includes(word) || content.toLowerCase().includes(toHex(word));
});

async function read(bytes: Uint8Array) {
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes).slice(), useSystemFonts: true });
  const pdf = await task.promise;
  const page = await pdf.getPage(1);
  const text = (await page.getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' ');
  const { fnArray } = await page.getOperatorList();
  const images = fnArray.filter((fn: number) => fn === pdfjs.OPS.paintImageXObject).length;
  await task.destroy();
  return { text, images };
}

/** The preview page and the saved file after deleting `deletions`, through what the app calls for each. */
async function both(bytes: Uint8Array, deletions: Listed[]) {
  return [
    await buildDeletePreviewPage(await openPreviewSource(bytes), 0, deletions),
    new Uint8Array(await (await deleteObjectsFromPdf(bytes, deletions)).arrayBuffer()),
  ];
}

async function expectGone(source: Uint8Array, word: string) {
  expect(await hasCopy(source, word)).toBe(true);
  const [clicked] = (await listDeletableObjects(source)).filter((o) => o.kind === 'text');
  for (const out of await both(source, [clicked])) {
    expect(await hasCopy(out, word)).toBe(false);
    expect((await read(out)).text).not.toContain(word);
  }
}

/** A page whose content is `content`, with Helvetica as /F1. */
async function pageOf(content: string) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  page.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { F1: font.ref } }));
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(content)));
  return doc.save({ useObjectStreams: false });
}

const line = (word: string, x = 72, y = 700, before = '') => `BT /F1 12 Tf ${before}${x} ${y} Td (${word}) Tj ET`;

describe('deleting one copy of something drawn twice', () => {
  it('removes the same text drawn twice', async () => {
    await expectGone(await pageOf(`${line('Tom')}\n${line('Tom')}`), 'Tom');
  });

  it('removes a copy drawn 0.3 pt aside (fake bold)', async () => {
    await expectGone(await pageOf(`${line('Tom')}\n${line('Tom', 72.3)}`), 'Tom');
  });

  it('removes invisible text under visible text', async () => {
    await expectGone(await pageOf(`${line('Tom', 72, 700, '3 Tr ')}\n${line('Tom', 72, 700, '0 Tr ')}`), 'Tom');
  });

  it('removes both copies of a Form drawn through two others in one place', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const { context } = doc;
    const form = (content: string, XObject: Record<string, PDFRef>) => context.register(context.stream(content, {
      Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 612, 792], Resources: { Font: { F1: font.ref }, XObject },
    }));
    const C = form(line('Tom'), {});
    const page = doc.addPage([612, 792]);
    page.node.set(PDFName.of('Resources'), context.obj({ XObject: { A: form('/C Do', { C }), B: form('/C Do', { C }) } }));
    page.node.set(PDFName.of('Contents'), context.register(context.stream('/A Do /B Do')));
    await expectGone(await doc.save({ useObjectStreams: false }), 'Tom');
  });

  const LOWER = 'q 1 0 0 1 0 -300 cm';

  /** A page that draws `content` with Forms F, G and A; A has no resources of its own, so it uses the page's. */
  async function pageWithForms(content: string, forms: { F: string; G?: string; A?: string }) {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const { context } = doc;
    const Font = { F1: font.ref };
    const form = (body: string, own: object) => context.register(context.stream(body, {
      Type: 'XObject', Subtype: 'Form', BBox: [0, -792, 612, 1584], ...own,
    }));
    const G = form(forms.G ?? '', { Resources: { Font } });
    const F = form(forms.F, { Resources: { Font, XObject: { G } } });
    const A = form(forms.A ?? '', {});
    const page = doc.addPage([612, 792]);
    page.node.set(PDFName.of('Resources'), context.obj({ Font, XObject: { F, A } }));
    page.node.set(PDFName.of('Contents'), context.register(context.stream(content)));
    return doc.save({ useObjectStreams: false });
  }

  it.each([
    ['a Form the page also draws elsewhere', `/F Do ${LOWER} /F Do Q ${line('Tom')}`, { F: line('Tom') }],
    ['a Form inside one the page also draws elsewhere', `/F Do ${LOWER} /F Do Q ${line('Tom')}`, { F: '/G Do', G: line('Tom') }],
    ['a Form that one without resources of its own draws elsewhere', `/A Do /F Do ${line('Tom')}`, { F: line('Tom'), A: `${LOWER} /F Do Q` }],
  ])('a click on page text leaves %s', async (_name, content, forms) => {
    const source = await pageWithForms(content, forms);
    const shown = async (bytes: Uint8Array) => (await read(bytes)).text.split('Tom').length - 1;
    expect(await shown(source)).toBe(3);
    const clicked = (await listDeletableObjects(source)).find((o) => o.formPath?.length === 0)!;
    for (const out of await both(source, [clicked])) expect(await shown(out)).toBe(2);
  });

  it('removes both copies inside a Form the page draws twice', async () => {
    await expectGone(await pageWithForms(`/F Do ${LOWER} /F Do Q`, { F: `${line('Tom')} ${line('Tom')}` }), 'Tom');
  });

  it('removes the same picture drawn twice', async () => {
    const doc = await PDFDocument.create();
    const png = await doc.embedPng(Uint8Array.from(atob(PNG_1X1_BASE64), (c) => c.charCodeAt(0)));
    const page = doc.addPage([612, 792]);
    page.drawImage(png, { x: 72, y: 600, width: 100, height: 50 });
    page.drawImage(png, { x: 72, y: 600, width: 100, height: 50 });
    const source = await doc.save({ useObjectStreams: false });
    expect((await read(source)).images).toBe(2);
    const [clicked] = await listDeletableObjects(source);
    const [preview, saved] = await both(source, [clicked]);
    expect((await read(preview)).images).toBe(0);
    expect((await read(saved)).images).toBe(0);
    // Only the saved file drops the picture itself; the preview page just stops drawing it.
    expect((await streams(saved)).filter((s) => s.dict.get(PDFName.of('Subtype'))?.toString() === '/Image')).toHaveLength(0);
  });

  it('leaves an equal word in another place', async () => {
    const source = await pageOf(`${line('Tom')}\n${line('Tom', 72, 600)}`);
    const [clicked] = await listDeletableObjects(source);
    for (const out of await both(source, [clicked])) {
      expect((await read(out)).text).toBe('Tom');
      expect(await hasCopy(out, 'Tom')).toBe(true);
    }
  });
});

const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
