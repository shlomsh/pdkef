// @vitest-environment jsdom
// PDK-176: reading the saved file's shape is an addition; when it throws, the
// rest of the check still stands and the failure is reported.
import { describe, expect, it, vi } from 'vitest';
import { termFinder } from '../find/finders.ts';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { buildPdf, openOriginal } from '../../../../test/support/redactCheckPdfs.test-helper.ts';
import { runSavedFileCheck } from './runCheck.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

/** A one-page saved file whose page draws one image by name but whose /Resources is a number, which pdf-lib refuses to read. */
async function malformedPicturePage(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([400, 200]);
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream('q 400 0 0 200 0 0 cm /Im0 Do Q')));
  page.node.set(PDFName.of('Resources'), doc.context.obj(5));
  return doc.save();
}

describe('runSavedFileCheck when the shape cannot be read', () => {
  it('keeps the other findings, shows no shape finding, and reports the failure', async () => {
    const originalBytes = await buildPdf([{ lines: ['Secret Alpha'] }]);
    const savedBytes = await malformedPicturePage();
    const { doc, close } = await openOriginal(originalBytes, PDFJS_WASM_URL);
    try {
      const term = { label: 'Secret Alpha', source: 'typed' as const, finder: termFinder('Secret Alpha') };
      const out = await runSavedFileCheck({ originalDoc: doc, originalBytes, savedBytes, boxes: [], extraTerms: [term], picturePages: [0] });
      expect(out.results[0].findings).toEqual([{ kind: 'visible-in-picture', pageIndex: 0 }]);
      expect(out.structure).toEqual({ hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] });
      expect(vi.mocked(reportError)).toHaveBeenCalledWith('redact', expect.any(Error), 'read_saved_structure');
    } finally {
      await close();
    }
  });
});
