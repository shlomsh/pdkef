// @vitest-environment jsdom
// PDK-176: reading the saved file's shape is an addition; when it throws, the
// rest of the check still stands and the failure is reported.
import { describe, expect, it, vi } from 'vitest';
import { termFinder } from '../find/finders.ts';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { buildPdf, buildUnreadableStructure, openOriginal } from '../../../../test/support/redactCheckPdfs.test-helper.ts';
import { runSavedFileCheck } from './runCheck.ts';
import { unusedPartsText } from './unusedParts.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });
vi.mock('./unusedParts.ts', { spy: true });

describe('runSavedFileCheck when the shape cannot be read', () => {
  it('keeps the other findings, shows no shape finding, says it was not read, and reports the failure', async () => {
    const originalBytes = await buildPdf([{ lines: ['Secret Alpha'] }]);
    const savedBytes = await buildUnreadableStructure();
    const { doc, close } = await openOriginal(originalBytes, PDFJS_WASM_URL);
    try {
      const term = { label: 'Secret Alpha', source: 'typed' as const, finder: termFinder('Secret Alpha') };
      const out = await runSavedFileCheck({ originalDoc: doc, originalBytes, savedBytes, boxes: [], extraTerms: [term], picturePages: [0] });
      expect(out.results[0].findings).toEqual([{ kind: 'visible-in-picture', pageIndex: 0 }]);
      expect(out.structure).toEqual({ hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] });
      expect(out.unread).toEqual({ structure: true, unusedParts: false, coveredWords: [] });
      expect(vi.mocked(reportError)).toHaveBeenCalledWith('redact', expect.any(Error), 'read_saved_structure');
    } finally {
      await close();
    }
  });
});

describe('runSavedFileCheck when the parts no page shows cannot be read (PDK-251)', () => {
  it('says so, and the rest of the check stands', async () => {
    const originalBytes = await buildPdf([{ lines: ['Secret Alpha'] }]);
    const savedBytes = await buildPdf([{ lines: ['Secret Alpha'] }]);
    const { doc, close } = await openOriginal(originalBytes, PDFJS_WASM_URL);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a file whose loose parts make pdf-lib throw also fails to open, so the throw itself is the only way in.
    vi.mocked(unusedPartsText).mockImplementationOnce(() => { throw new TypeError('damaged part'); });
    try {
      const term = { label: 'Secret Alpha', source: 'typed' as const, finder: termFinder('Secret Alpha') };
      const out = await runSavedFileCheck({ originalDoc: doc, originalBytes, savedBytes, boxes: [], extraTerms: [term], picturePages: [] });
      expect(out.unread).toEqual({ structure: false, unusedParts: true, coveredWords: [] });
      expect(out.results[0].findings).toMatchObject([{ kind: 'in-text', pageIndex: 0 }]);
      expect(vi.mocked(reportError)).toHaveBeenCalledWith('redact', expect.any(Error), 'read_unused_parts');
    } finally {
      await close();
    }
  });
});
