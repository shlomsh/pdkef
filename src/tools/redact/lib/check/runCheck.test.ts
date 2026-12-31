// @vitest-environment jsdom
import { getDocument } from 'pdfjs-dist';
import { describe, expect, it, vi } from 'vitest';
import { GLYPH_BUDGET } from '../find/itemGlyphs.ts';
import { termFinder } from '../find/finders.ts';
import { readSearchablePage } from '../find/readSearchablePage.ts';
import { getPdfjs } from '#lib/pdf/loadPdfjs.js';
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';
import { PdfParseFailed } from '#lib/pdf/pdfErrors.ts';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { boxAroundLine, buildPdf, openOriginal } from '../../../../test/support/redactCheckPdfs.test-helper.ts';
import type { PageSpec } from '../../../../test/support/redactCheckPdfs.test-helper.ts';
import type { CheckBox, CheckTerm } from './types.ts';

// Spy-through: the shipped pdf.js runs for real; the spy shows which loading tasks the check opened.
vi.mock('pdfjs-dist', { spy: true });

import { runSavedFileCheck } from './runCheck.ts';
import { pdfLibCannotParse } from '../../../../test/support/pdfLibCannotParse.ts';
import { laterRevisionLostPages } from '../../../../test/support/pdfPageTreeFixtures.ts';

const blackout = (pageIndex: number, row: number, width?: number): CheckBox => ({ pageIndex, type: 'blackout', ...boxAroundLine(row, width) });

/** Builds the original and the saved file, runs the real check, and closes the original again. */
async function run(original: PageSpec[], saved: PageSpec[], rest: { onProgress?: (fraction: number) => void; boxes?: CheckBox[]; extraTerms?: CheckTerm[]; picturePages?: number[]; savedTitle?: string; originalTitle?: string; measure?: never; onPart?: (part: string, ms: number) => void } = {}) {
  const originalBytes = await buildPdf(original, { title: rest.originalTitle });
  const savedBytes = await buildPdf(saved, { title: rest.savedTitle });
  const { doc, close } = await openOriginal(originalBytes, PDFJS_WASM_URL);
  try {
    return await runSavedFileCheck({ originalDoc: doc, originalBytes, savedBytes, boxes: rest.boxes ?? [], extraTerms: rest.extraTerms ?? [], picturePages: rest.picturePages ?? [], measure: rest.measure, onProgress: rest.onProgress, onPart: rest.onPart });
  } finally {
    await close();
  }
}

const SECRET: PageSpec = { lines: ['Secret Alpha'] };

describe('runSavedFileCheck', () => {
  it('says how long each part of the check took, for the report of a slow save', async () => {
    const parts: Record<string, number> = {};
    await run([SECRET], [{}], { boxes: [blackout(0, 0)], onPart: (part, ms) => { expect(ms).toBeGreaterThanOrEqual(0); parts[part] = ms; } });
    expect(Object.keys(parts)).toEqual(['check_original', 'check_open', 'check_boxes', 'check_saved', 'check_details', 'check_match', 'check_sight']);
    expect(parts.check_open + parts.check_boxes).toBeLessThanOrEqual(parts.check_saved);
    expect(parts.check_details).toBeLessThanOrEqual(parts.check_match);
  });

  it('reports the share done as it goes: never backwards, within 0..1, ending at 1 (PDK-179)', async () => {
    const seen: number[] = [];
    await run([SECRET, SECRET], [{}, {}], { boxes: [blackout(0, 0), blackout(1, 0)], onProgress: (fraction) => seen.push(fraction) });
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.every((fraction) => fraction >= 0 && fraction <= 1)).toBe(true);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen[seen.length - 1]).toBe(1);
  });

  it('reads every original page into the context, with its text, size and the boxes', async () => {
    const boxes = [blackout(1, 0)];
    const out = await run([{ lines: ['Hello world'] }, { lines: ['Secret Beta'] }], [{}, {}], { boxes });
    expect(out.context.original).toHaveLength(2);
    expect(out.context.original[0].text.text).toContain('Hello world');
    expect(out.context.original[1].text.text).toContain('Secret Beta');
    expect(out.context.original[0].geometry).toMatchObject({ width: 400, height: 200 });
    expect(out.context.boxes).toBe(boxes);
    expect(out.unread).toBeNull();
  });

  it('reads the saved file into the context, and keeps the picture pages the export reported', async () => {
    const out = await run([SECRET, SECRET], [{ lines: ['Kept text'] }, {}], { picturePages: [1] });
    expect(out.context.saved.pages[0].text.text).toContain('Kept text');
    expect(out.context.saved.picturePages).toEqual([1]);
  });

  it('reads glyphs for every page while under the budget, and covered terms come only from boxed pages', async () => {
    const out = await run([{ lines: ['Secret Alpha'] }, { lines: ['Unboxed Words'] }], [{}, {}], { boxes: [blackout(0, 0)] });
    expect(out.context.original.every((page) => page.glyphs && page.glyphs.length > 0)).toBe(true);
    expect(out.results.map((r) => r.term.label)).toEqual(['Secret Alpha']);
  });

  it('reads glyphs for a boxed page even when the pages before it are over the glyph budget', async () => {
    // Page 0 alone holds more glyphs than the budget, so an unboxed page after it keeps none.
    const out = await run(
      [{ glyphRun: GLYPH_BUDGET + 1 }, { lines: ['Unboxed Words'] }, { lines: ['Secret Alpha'] }],
      [{}, {}, {}],
      { boxes: [blackout(2, 0)] },
    );
    expect(out.context.original[0].glyphs).toHaveLength(GLYPH_BUDGET + 1);
    expect(out.context.original[1].glyphs).toBeNull();
    expect(out.context.original[2].glyphs?.length).toBeGreaterThan(0);
    expect(out.results.map((r) => r.term.label)).toEqual(['Secret Alpha']);
  }, 60_000);

  it('does not read again the original pages that were read while the person was marking', async () => {
    const originalBytes = await buildPdf([SECRET, { lines: ['Unboxed Words'] }]);
    const savedBytes = await buildPdf([{}, { lines: ['Unboxed Words'] }]);
    const { doc, close } = await openOriginal(originalBytes, PDFJS_WASM_URL);
    try {
      const pdfjs = await getPdfjs();
      const read = [await readSearchablePage(pdfjs, doc, 0), await readSearchablePage(pdfjs, doc, 1)];
      const getPage = vi.spyOn(doc, 'getPage');
      const out = await runSavedFileCheck({ originalDoc: doc, originalBytes, savedBytes, boxes: [blackout(0, 0)], extraTerms: [], picturePages: [] });
      expect(getPage).not.toHaveBeenCalled();
      expect(out.context.original).toEqual(read);
      expect(out.results.map((r) => r.term.label)).toEqual(['Secret Alpha']);
    } finally {
      await close();
    }
  });

  it('gives no covered term for a boxed page whose text cannot be read', async () => {
    const originalBytes = await buildPdf([SECRET]);
    const { doc, close } = await openOriginal(originalBytes, PDFJS_WASM_URL);
    const page = await doc.getPage(1);
    page.getOperatorList = () => Promise.reject(new Error('broken content stream'));
    const consoleError = vi.spyOn(console, 'error');
    try {
      const out = await runSavedFileCheck({ originalDoc: doc, originalBytes, savedBytes: await buildPdf([{}]), boxes: [blackout(0, 0)], extraTerms: [], picturePages: [] });
      expect(out.context.original[0].glyphs).toBeNull();
      expect(out.results).toEqual([]);
      expect(out.unread).toEqual({ structure: false, unusedParts: false, coveredWords: [0] });
      expect(consoleError.mock.calls).toEqual([["Redact could not read a page's text", expect.objectContaining({ message: 'broken content stream' })]]);
    } finally {
      consoleError.mockRestore();
      await close();
    }
  });

  it('reports a Blackout that did not flatten as not solid, and a flattened one as solid', async () => {
    const boxes = [blackout(0, 0)];
    const flattened = await run([SECRET], [{ blackouts: [boxes[0]] }], { boxes });
    expect(flattened.unsolidPages).toEqual([]);
    // The saved page still shows "Secret Alpha" where the box was drawn.
    const unflattened = await run([SECRET], [SECRET], { boxes });
    expect(unflattened.unsolidPages).toEqual([0]);
  });

  it('checks each box against its own saved page', async () => {
    const boxes = [blackout(0, 0, 30), blackout(1, 1, 60)];
    // Both flattened, each at its own place: neither page is flagged.
    const both = await run([SECRET, SECRET], [{ blackouts: [boxes[0]] }, { blackouts: [boxes[1]] }], { boxes });
    expect(both.unsolidPages).toEqual([]);
    // Only page 0 flattened: page 1 is flagged, though page 0's page is the solid one.
    const second = await run([SECRET, SECRET], [{ blackouts: [boxes[0]] }, SECRET], { boxes });
    expect(second.unsolidPages).toEqual([1]);
    // Only page 1 flattened: page 0 is flagged.
    const first = await run([SECRET, SECRET], [SECRET, { blackouts: [boxes[1]] }], { boxes });
    expect(first.unsolidPages).toEqual([0]);
  });

  it('flags a page once, however many of its boxes are not solid', async () => {
    const boxes = [blackout(0, 0), blackout(0, 1), blackout(1, 0)];
    const out = await run([{ lines: ['Secret Alpha', 'Secret Beta'] }, SECRET], [{ lines: ['Secret Alpha', 'Secret Beta'] }, SECRET], { boxes });
    expect(out.unsolidPages).toEqual([0, 1]);
  });

  it('reads the saved file\'s shape: a page the export reported as a picture that still holds text is flagged (PDK-176)', async () => {
    const out = await run([SECRET, SECRET], [SECRET, { lines: ['Kept text'] }], { picturePages: [0] });
    expect(out.structure).toEqual({ hiddenPages: 0, notOnlyPicture: [0], undrawnParts: [], unshownFormParts: [] });
    const none = await run([SECRET], [{ lines: ['Kept text'] }]);
    expect(none.structure).toEqual({ hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] });
  });

  it('never flags a page for a blur box', async () => {
    const blur: CheckBox = { pageIndex: 0, type: 'blur', ...boxAroundLine(0) };
    const out = await run([SECRET], [SECRET], { boxes: [blur] });
    expect(out.unsolidPages).toEqual([]);
  });

  it('checks covered and extra terms together, dropping repeats by label', async () => {
    const out = await run(
      [{ lines: ['Secret Alpha', 'Other words'] }],
      [{ lines: ['Secret Alpha'] }],
      { boxes: [blackout(0, 0)], extraTerms: [
        { label: 'secret  alpha ', source: 'deleted', finder: termFinder('secret alpha') },
        { label: 'Other words', source: 'deleted', finder: termFinder('Other words') },
      ] },
    );
    expect(out.results.map((r) => [r.term.label, r.term.source])).toEqual([['Secret Alpha', 'covered'], ['Other words', 'deleted']]);
    // The saved file still carries "Secret Alpha" as text, and not the other words.
    expect(out.results.map((r) => r.findings.length)).toEqual([1, 0]);
  });

  it('lists the words the boxes cover and the deleted words, and no row for the search that found the boxes (RED-66)', async () => {
    const boxes = [blackout(0, 0), blackout(1, 0)];
    const out = await run([{ lines: ['Jane Doe'] }, { lines: ['Jane Doe'] }], [{}, {}], { boxes });
    expect(out.results.map((r) => r.term.label)).toEqual(['Jane Doe']);
    expect(out.results.every((r) => r.term.source === 'covered')).toBe(true);
    expect(out.results.map((r) => r.term.label)).not.toContain('jane doe');

    const withDeleted = await run([{ lines: ['Jane Doe', 'Other words'] }], [{}], {
      boxes: [blackout(0, 0)],
      extraTerms: [{ label: 'Other words', source: 'deleted', finder: termFinder('Other words') }],
    });
    expect(withDeleted.results.map((r) => [r.term.label, r.term.source])).toEqual([['Jane Doe', 'covered'], ['Other words', 'deleted']]);
  });

  it('returns what both files say about themselves', async () => {
    const out = await run([SECRET], [SECRET], { originalTitle: 'Original title', savedTitle: 'Saved title' });
    expect(out.traces.original.title).toBe('Original title');
    expect(out.traces.saved.title).toBe('Saved title');
  });

  it('passes the measure through to the context', async () => {
    const measure = vi.fn() as never;
    const out = await run([SECRET], [SECRET], { measure });
    expect(out.context.measure).toBe(measure);
  });

  it('destroys the loading task even when checking the saved file fails', async () => {
    vi.mocked(getDocument).mockClear();
    // A box on a page the saved file does not have.
    await expect(run([SECRET, SECRET], [SECRET], { boxes: [blackout(1, 0)] })).rejects.toThrow();
    const opened = vi.mocked(getDocument).mock.results.map((result) => result.value as ReturnType<typeof getDocument>);
    expect(opened).toHaveLength(1);
    expect(opened[0].destroyed).toBe(true);
  });

  it('checks the saved file alone when the original cannot be parsed by pdf-lib', async () => {
    const originalBytes = pdfLibCannotParse(await buildPdf([SECRET], { useObjectStreams: false }));
    await expect(openPdfDoc(originalBytes, { updateMetadata: false })).rejects.toBeInstanceOf(PdfParseFailed);
    const savedBytes = await buildPdf([{}], { title: 'Saved title' });
    const { doc, close } = await openOriginal(originalBytes, PDFJS_WASM_URL);
    try {
      const out = await runSavedFileCheck({ originalDoc: doc, originalBytes, savedBytes, boxes: [blackout(0, 0)], extraTerms: [], picturePages: [0] });
      expect(out.traces.original).toMatchObject({ title: null, attachments: [], thumbnails: [], pageDetails: [], pieceInfo: false });
      expect(out.traces.saved.title).toBe('Saved title');
    } finally {
      await close();
    }
  });

  it('reads the original\'s traces when its latest revision lost the page list (DEBT-55)', async () => {
    const originalBytes = laterRevisionLostPages();
    const savedBytes = await buildPdf([{}, {}, {}]);
    const { doc, close } = await openOriginal(originalBytes, PDFJS_WASM_URL);
    try {
      const out = await runSavedFileCheck({ originalDoc: doc, originalBytes, savedBytes, boxes: [], extraTerms: [], picturePages: [] });
      expect(out.context.original).toHaveLength(3);
      expect(out.traces.original.pageDetails).toEqual([]);
    } finally {
      await close();
    }
  });

  it('names the matching as the stage when matching throws', async () => {
    const finder = () => { throw new Error('matching failed'); };
    await expect(run([SECRET], [SECRET], { extraTerms: [{ label: 'Secret', source: 'deleted', finder }] }))
      .rejects.toMatchObject({ name: expect.stringMatching(/^RedactCheck/), facts: { stage: 'match' } });
  });

  it('still throws when the original fails for another reason, naming the stage', async () => {
    const savedBytes = await buildPdf([SECRET]);
    const { doc, close } = await openOriginal(await buildPdf([SECRET]), PDFJS_WASM_URL);
    try {
      await expect(runSavedFileCheck({ originalDoc: doc, originalBytes: new Uint8Array(), savedBytes, boxes: [], extraTerms: [], picturePages: [] }))
        .rejects.toMatchObject({ name: expect.stringMatching(/^RedactCheck/), facts: { stage: 'original_traces', pages: '1' } });
    } finally {
      await close();
    }
  });
});
