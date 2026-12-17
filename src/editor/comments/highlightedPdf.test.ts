import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import type { CommentElement, HighlightElement } from '../model/editorModel.ts';
import { buildHighlightedPdf, YELLOW } from '../../test/support/highlightedPdf.js';
import { withLaterRevisionLostPages } from '../../test/support/pdfPageTreeFixtures.ts';
import { reportMaintenanceEvent } from '#lib/telemetry/maintenanceTelemetry.ts';
import { importStandardAnnotations } from './importAnnotations.ts';

vi.mock('#lib/telemetry/maintenanceTelemetry.ts', { spy: true });
const pageTreeEvents = () => vi.mocked(reportMaintenanceEvent).mock.calls.filter(([event]) => event.name === 'pdf_page_tree');

const toBuffer = (bytes: Uint8Array) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
const LINE = 'A line of text a student would highlight';

describe('buildHighlightedPdf: Sign reads the fixture back through importAnnotations', () => {
  it('turns a plain highlight into a yellow highlight over the named line and strips the annotation', async () => {
    const bytes = await buildHighlightedPdf({ lines: [{ text: LINE, y: 700 }], highlights: [{ line: LINE }] });
    const { elements, bytes: stripped } = await importStandardAnnotations(toBuffer(bytes));
    expect(elements).toHaveLength(1);
    const h = elements[0] as HighlightElement;
    expect(h).toMatchObject({ type: 'highlight', pageIndex: 0, color: '#FFF34D' });
    expect(h.left).toBeCloseTo((72 / 612) * 100, 0);
    expect(h.top).toBeGreaterThan(8);
    expect(h.top).toBeLessThan(14);
    expect(YELLOW).toHaveLength(3);
    expect(stripped.byteLength).not.toBe(bytes.byteLength);
  });

  it('turns /Contents, /M and a closed /Popup into a comment anchored to the highlight', async () => {
    const bytes = await buildHighlightedPdf({
      lines: [{ text: LINE, y: 700 }],
      highlights: [{ line: LINE, contents: 'Check this', modified: Date.UTC(2026, 10, 1, 9, 0, 0), popup: true }],
    });
    const { elements } = await importStandardAnnotations(toBuffer(bytes));
    expect(elements.map((e) => e.type)).toEqual(['highlight', 'comment']);
    const c = elements[1] as CommentElement;
    expect(c).toMatchObject({ comment: 'Check this', commentedAt: Date.UTC(2026, 10, 1, 9, 0, 0), anchor: { kind: 'element', elementId: elements[0].id } });
  });
});

describe('importStandardAnnotations: a PDF whose latest revision lost its page list (DEBT-55)', () => {
  beforeEach(() => vi.mocked(reportMaintenanceEvent).mockClear());
  const lostPages = async () => toBuffer(withLaterRevisionLostPages(
    await buildHighlightedPdf({ lines: [{ text: LINE, y: 700 }], highlights: [{ line: LINE, contents: 'Check this' }] }),
  ));

  it('reads its highlights back and hands back a file whose pages pdf-lib can count, reporting nothing by default', async () => {
    const { elements, bytes } = await importStandardAnnotations(await lostPages());
    expect(elements.map((e) => e.type)).toEqual(['highlight', 'comment']);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    expect(pageTreeEvents()).toHaveLength(0);
  });

  it('reports the repair once when asked to', async () => {
    await importStandardAnnotations(await lostPages(), { report: true });
    expect(pageTreeEvents()).toHaveLength(1);
  });
});

