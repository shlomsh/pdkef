import { describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';

vi.mock('#lib/telemetry/maintenanceTelemetry.ts', { spy: true });

import { MergeFileError, inspectPdf, mergePdfs } from './merge.js';
import { noPagesKey, noRoot } from '../../../test/support/pdfPageTreeFixtures';
import '#editor/adapters/pdf/keptPages.ts'; // loaded here, not inside a test's timeout

// DEBT-55: a PDF whose catalog lost its /Pages loads in pdf-lib and throws at getPageCount().
const pdfFile = (bytes: Uint8Array, name: string) => new File([bytes as BlobPart], name, { type: 'application/pdf' });

async function healthyTwoPageFile() {
  const doc = await PDFDocument.create();
  doc.addPage([111, 500]);
  doc.addPage([112, 500]);
  return pdfFile(await doc.save(), 'two.pdf');
}

describe('Merge with a lost page tree', () => {
  it('inspects a file whose catalog lost /Pages and merges every page of it', async () => {
    const broken = pdfFile(noPagesKey(), 'broken.pdf');
    expect((await inspectPdf(broken)).pageCount).toBe(3);

    const merged = await mergePdfs([broken, await healthyTwoPageFile()]);
    const out = await PDFDocument.load(await merged.arrayBuffer());
    expect(out.getPages().map((p) => p.getSize().width)).toEqual([200, 300, 400, 111, 112]);
  });

  it('reports a page tree nothing survives of as an unreadable file, not a raw pdf-lib error', async () => {
    const error = await inspectPdf(pdfFile(noRoot(), 'gone.pdf'), 4).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MergeFileError);
    expect(error).toMatchObject({ reason: 'unreadable', fileIndex: 4 });
  });
});
