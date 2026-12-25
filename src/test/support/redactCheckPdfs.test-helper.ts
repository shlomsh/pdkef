/**
 * Real files for the Redact check's `runCheck.test.ts`: small PDFs built with pdf-lib and opened in the legacy pdf.js build,
 * so the whole check runs on real bytes, painted into jsdom's real canvas. Only pdf.js's worker URL is set for node.
 */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pointAtLegacyWorker } from './realPdfjs.ts';
import { PDFDocument, type PDFImage, PDFName, StandardFonts, TextRenderingMode, rgb, setTextRenderingMode } from '@cantoo/pdf-lib';
import type { PDFDocumentProxy } from 'pdfjs-dist';

/** A box in page percent, as the Redact check takes them (structurally its PercentBox). */
type PercentBox = { left: number; top: number; width: number; height: number };

const ONE_PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

export const PAGE_WIDTH = 400;
export const PAGE_HEIGHT = 200;

/** A page of text lines, with black rectangles drawn over `blackouts` (page-percent boxes, as the check takes them). */
export interface PageSpec {
  /** Drawn at 20pt from the left, one line per entry from y=150 downwards in 40pt steps. */
  lines?: string[];
  /** One text run of this many glyphs, drawn off the page: a page that is over the glyph budget on its own. */
  glyphRun?: number;
  blackouts?: PercentBox[];
  /** The sheet's colour, 0 to 1 each; white without one. */
  paper?: [number, number, number];
  /** Coloured panels behind the text, 0 to 1 each. */
  panels?: (PercentBox & { color: [number, number, number] })[];
  /** Images; the same `which` is one picture the file holds once and draws again. */
  pictures?: (PercentBox & { which: number })[];
  /** Text a reader cannot see: white on the white page, or shown with the invisible render mode. */
  unseen?: 'white' | 'invisible';
}

/** Where a text line sits, as a page-percent box that covers it (line `row` of a PageSpec). */
export function boxAroundLine(row: number, width = 50): PercentBox {
  const baseline = 150 - row * 40;
  return { left: 3, top: ((PAGE_HEIGHT - baseline - 22) / PAGE_HEIGHT) * 100, width, height: (32 / PAGE_HEIGHT) * 100 };
}

export async function buildPdf(pages: PageSpec[], options: { title?: string; useObjectStreams?: boolean; attachment?: string } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  if (options.title) doc.setTitle(options.title);
  if (options.attachment) await doc.attach(new TextEncoder().encode('Secret Alpha'), options.attachment, { mimeType: 'text/plain' });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pictures = new Map<number, PDFImage>();
  for (const { which } of pages.flatMap((spec) => spec.pictures ?? [])) {
    if (!pictures.has(which)) pictures.set(which, await doc.embedPng(ONE_PIXEL));
  }
  for (const spec of pages) {
    const page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    if (spec.unseen === 'invisible') page.pushOperators(setTextRenderingMode(TextRenderingMode.Invisible));
    if (spec.paper) page.drawRectangle({ x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT, color: rgb(...spec.paper) });
    for (const { left, top, width, height, color: fill } of spec.panels ?? []) {
      page.drawRectangle({
        x: (left / 100) * PAGE_WIDTH, y: PAGE_HEIGHT * (1 - (top + height) / 100),
        width: (width / 100) * PAGE_WIDTH, height: (height / 100) * PAGE_HEIGHT, color: rgb(...fill),
      });
    }
    for (const { left, top, width, height, which } of spec.pictures ?? []) {
      page.drawImage(pictures.get(which)!, {
        x: (left / 100) * PAGE_WIDTH, y: PAGE_HEIGHT * (1 - (top + height) / 100), width: (width / 100) * PAGE_WIDTH, height: (height / 100) * PAGE_HEIGHT,
      });
    }
    const color = spec.unseen === 'white' ? rgb(1, 1, 1) : rgb(0, 0, 0);
    (spec.lines ?? []).forEach((line, row) => page.drawText(line, { x: 20, y: 150 - row * 40, size: 20, font, color }));
    if (spec.glyphRun) page.drawText('A'.repeat(spec.glyphRun), { x: 0, y: -50, size: 1, font });
    for (const box of spec.blackouts ?? []) {
      const height = (box.height / 100) * PAGE_HEIGHT;
      page.drawRectangle({
        x: (box.left / 100) * PAGE_WIDTH,
        y: PAGE_HEIGHT - (box.top / 100) * PAGE_HEIGHT - height,
        width: (box.width / 100) * PAGE_WIDTH,
        height,
        color: rgb(0, 0, 0),
      });
    }
  }
  return new Uint8Array(await doc.save({ useObjectStreams: options.useObjectStreams ?? true }));
}

/** A saved copy whose one page draws a picture but whose /Resources is a number, so pdf-lib refuses to read its structure. */
export async function buildUnreadableStructure(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const { node } = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream('q 400 0 0 200 0 0 cm /Im0 Do Q')));
  node.set(PDFName.of('Resources'), doc.context.obj(5));
  return new Uint8Array(await doc.save());
}

pointAtLegacyWorker(pdfjs);

/** The original file as the island holds it: an open pdf.js document. Call `close` when done. */
export async function openOriginal(bytes: Uint8Array, wasmUrl: string): Promise<{ doc: PDFDocumentProxy; close: () => Promise<void> }> {
  const task = pdfjs.getDocument({ data: bytes.slice(), wasmUrl });
  return { doc: await task.promise, close: () => task.destroy() };
}
