import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pointAtLegacyWorker } from '../../../test/support/realPdfjs.ts';
import { buildPdf, buildUnreadableStructure, openOriginal } from '../../../test/support/redactCheckPdfs.test-helper.ts';

import { reportError } from '#lib/telemetry/errorReport.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });
// Spy-through: the real check runs on real files. A few tests force a rejection or a slow check on it.
vi.mock('../lib/check/runCheck.ts', { spy: true });

import useSavedFileCheck from './useSavedFileCheck.ts';
import type { SavedFileCheckState } from './useSavedFileCheck.ts';
import type { Uncounted } from '../lib/checkHold.ts';
import { detailsSurvivedAnnouncement as DETAILS_SURVIVED_ANNOUNCEMENT } from '../lib/check/checkCopy.ts';
import { runSavedFileCheck } from '../lib/check/runCheck.ts';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import { HeldFile } from '../../../test/support/heldFile.ts';
import { termFinder } from '../lib/find/finders.ts';
import type { CheckTerm } from '../lib/check/types.ts';
import { createCheckGate, type CheckGate, type CheckVerdict } from '../lib/checkGate.ts';

const toBuffer = (data: Uint8Array) => data.slice().buffer as ArrayBuffer;

// Real files: the original as the island holds it (open in pdf.js, its bytes kept) and a plain saved export.
pointAtLegacyWorker(pdfjs);

let originalBytes: Uint8Array;
let savedPlain: Uint8Array;
let original: { doc: PDFDocumentProxy; close: () => Promise<void> };
/** A saved export that still carries a page picture, which the check must report. */
let savedWithThumbnail: Uint8Array;
beforeAll(async () => {
  originalBytes = await buildPdf([{ lines: ['Secret Alpha'] }], { title: 'Held title' });
  savedPlain = await buildPdf([{}]);
  original = await openOriginal(originalBytes, PDFJS_WASM_URL);
  const doc = await PDFDocument.load(await buildPdf([{}]));
  doc.getPage(0).node.set(PDFName.of('Thumb'), doc.context.stream(new Uint8Array(1)));
  savedWithThumbnail = new Uint8Array(await doc.save());
});
afterAll(() => original.close());

/** A saved export Blob. */
const exportOf = (data: Uint8Array) => new Blob([data as BlobPart]);
const unreadable = () => Object.assign(new Error('The requested file could not be read'), { name: 'NotReadableError' });

/** PDK-179: the export asks the check through the gate, before the copy leaves; the verdict says whether it may. */
async function run(saved: Blob, heldBytes: ArrayBuffer | null = toBuffer(originalBytes), { picturePages = [], deletedWords = [], uncounted = 'all', onPart }: { picturePages?: number[]; deletedWords?: CheckTerm[]; uncounted?: Uncounted; onPart?: (part: string) => void } = {}) {
  const pdfDocument = original.doc;
  const gate = createCheckGate();
  let latest: SavedFileCheckState = { status: 'idle' };
  function Probe() {
    latest = useSavedFileCheck({
      gate, pdfDocument, originalBytes: heldBytes, saved, boxes: [], deletedWords, picturePages, uncounted, skipped: [],
      detailEdits: {} as never, detailRows: [],
    }).state;
    return null;
  }
  const container = document.createElement('div');
  act(() => render(<Probe />, container));
  let verdict: CheckVerdict | undefined;
  await act(async () => { verdict = await gate.verify(saved, () => {}, onPart); });
  // Then the promise work still queued behind that state (a report, an announcement) runs.
  await act(async () => { await drainPromises(); });
  return Object.assign(latest, { verdict });
}

describe('useSavedFileCheck: the check times its parts (PDK-249)', () => {
  it('passes each part on to whoever asked for the check', async () => {
    const parts: string[] = [];
    await run(exportOf(savedPlain), undefined, { onPart: (part) => { parts.push(part); } });
    expect(parts).toContain('check_saved');
  });
});

describe('useSavedFileCheck: a Delete that did not come out', () => {
  // The saved file is the original itself, so the words marked as deleted are all still in it.
  it('says so in the verdict, apart from a word left somewhere', async () => {
    const deleted = { label: 'Secret Alpha', source: 'deleted' as const, finder: termFinder('Secret Alpha'), deletedOn: [0] };
    const failed = await run(exportOf(originalBytes), toBuffer(originalBytes), { deletedWords: [deleted] });
    expect(failed.verdict).toEqual({ found: ['word'], undeleted: true });
  });
});

describe('useSavedFileCheck: a part of the copy that could not be read (PDK-251)', () => {
  it('is not clean', async () => {
    const state = await run(exportOf(await buildUnreadableStructure()), toBuffer(originalBytes), { picturePages: [0] });
    expect(state.status).toBe('done');
    expect(state.verdict).toEqual({ unread: { structure: true, unusedParts: false, coveredWords: [] } });
  });

  it('still holds the copy for what the rest of the check found', async () => {
    const deleted = { label: 'Secret Alpha', source: 'deleted' as const, finder: termFinder('Secret Alpha'), deletedOn: [0] };
    const state = await run(exportOf(await buildUnreadableStructure()), toBuffer(originalBytes), { picturePages: [0], deletedWords: [deleted] });
    expect(state.verdict).toMatchObject({ found: ['word'] });
  });
});

const reportedNames = () => vi.mocked(reportError).mock.calls.map(([, error]) => error.name);

describe('useSavedFileCheck read errors', () => {
  beforeEach(() => {
    vi.mocked(reportError).mockClear();
    vi.mocked(runSavedFileCheck).mockClear();
    vi.spyOn(console, 'error');
  });
  afterEach(() => vi.restoreAllMocks());

  it('names a NotReadableError on the saved blob, with no failed state', async () => {
    const saved = Object.assign(new Blob(['x']), { arrayBuffer: () => Promise.reject(unreadable()) });
    const state = await run(saved);
    expect(reportedNames()).toEqual(['RedactCheckReadCopyFileUnreadable']);
    expect(state.status).toBe('idle');
    expect(state.verdict).toBe('unchecked');
  });

  it('still reports any other read error and shows the failed state', async () => {
    const saved = Object.assign(new Blob(['x']), { arrayBuffer: () => Promise.reject(new TypeError('boom')) });
    const state = await run(saved);
    expect(reportedNames()).toEqual(['RedactCheckReadCopyCodeBroke']);
    expect(state.status).toBe('failed');
    // A check that could not run never holds the download.
    expect(state.verdict).toEqual({ unchecked: 'failed' });
  });

  it('still reports an error from the check itself', async () => {
    // Not a PDF: the real check fails on it.
    const saved = exportOf(new TextEncoder().encode('this is not a pdf'));
    const state = await run(saved);
    expect(reportError).toHaveBeenCalledWith('redact', expect.anything(), 'check_saved_file');
    expect(state.status).toBe('failed');
  });

  // RED-69: a tab left open across a deploy cannot load the check's chunk; a reload fixes it.
  it('asks for a reload, and still reports, when the check code cannot load', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the real chunk loads here, so the one failure it cannot produce is the rejection itself.
    vi.mocked(runSavedFileCheck).mockRejectedValueOnce(new TypeError('Importing a module script failed.'));
    const saved = exportOf(savedPlain);
    const state = await run(saved);
    expect(reportedNames()).toEqual(['RedactCheckCodeNotLoaded']);
    expect(state.status).toBe('updated');
    expect(state.verdict).toEqual({ unchecked: 'updated' });
  });

  it('names a check that had nothing to read against, and not for a picture', async () => {
    const state = await run(exportOf(savedPlain), null);
    expect(state.verdict).toBe('unchecked');
    expect(reportedNames()).toEqual(['RedactCheckNoDocument']);
    vi.mocked(reportError).mockClear();
    await run(new Blob(['p'], { type: 'image/png' }), null);
    expect(reportError).not.toHaveBeenCalled();
  });

  // DEBT-51: the File may have moved on disk; the bytes read at load are what the check compares.
  it('checks against the held bytes, so a File that moved on disk cannot fail it', async () => {
    const saved = exportOf(savedPlain);
    const state = await run(saved);
    expect(reportError).not.toHaveBeenCalled();
    expect(state.status).toBe('done');
    expect(state.verdict).toBe('clean');
    // The original it compared is the held bytes, read for real.
    expect(state).toMatchObject({ status: 'done', outcome: { traces: { original: { title: 'Held title' } } } });
  });
});

describe('useSavedFileCheck says why it holds, and reports an export of ours that went wrong (PDK-181)', () => {
  const word: CheckTerm = { label: 'Zebrafish', source: 'deleted', finder: termFinder('Zebrafish') };
  let savedWithWord: Blob;
  beforeAll(async () => { savedWithWord = exportOf(await buildPdf([{ lines: ['Zebrafish'], unseen: 'white' }])); });
  beforeEach(() => { vi.mocked(reportError).mockClear(); });

  const inSight = async () => exportOf(await buildPdf([{ lines: ['Zebrafish'] }]));

  it('says nothing about a word in plain sight once the places were counted', async () => {
    const state = await run(await inSight(), undefined, { deletedWords: [word], uncounted: [] });
    expect(state.verdict).toBe('clean');
    expect(state).toMatchObject({ outcome: { results: [{ findings: [] }] } });
  });

  it('holds for a word in plain sight when the places were not counted', async () => {
    const state = await run(await inSight(), undefined, { deletedWords: [word] });
    expect(state.verdict).toEqual({ found: ['word'] });
    expect(state).toMatchObject({ outcome: { results: [{ findings: [{ kind: 'in-text', pageIndex: 0 }] }] } });
  });

  it('a word nobody sees is a reason, never an error', async () => {
    const state = await run(savedWithWord, undefined, { deletedWords: [word], uncounted: [] });
    expect(state.verdict).toEqual({ found: ['word'] });
    expect(reportError).not.toHaveBeenCalled();
  });

  it('a covered page that holds more than its picture is a reason and an error, with nothing from the document', async () => {
    const state = await run(savedWithWord, undefined, { deletedWords: [word], picturePages: [0] });
    expect(state.verdict).toEqual({ found: ['word', 'structure'] });
    expect(reportError).toHaveBeenCalledTimes(1);
    const [tool, error, step] = vi.mocked(reportError).mock.calls[0]! as unknown as [string, Error & { facts: object }, string];
    expect([tool, error.name, step]).toEqual(['redact', 'RedactExportWentWrong', 'export_went_wrong']);
    expect(error.facts).toMatchObject({ more_than_picture: true, box_not_solid: false, pages: '1', picture_pages: '1' });
    expect(JSON.stringify([error.message, error.facts])).not.toMatch(/Zebrafish|Secret|Held title/);
  });

  it('a surviving detail is reported once, by its own report', async () => {
    const state = await run(exportOf(savedWithThumbnail));
    expect(state.verdict).toEqual({ found: ['detail'] });
    expect(vi.mocked(reportError).mock.calls.map(([, , step]) => step)).toEqual(['export_trace_survived']);
  });

  it('nor is one that survives on a covered page, though the page then holds more than its picture', async () => {
    const state = await run(exportOf(savedWithThumbnail), undefined, { picturePages: [0] });
    expect(state.verdict).toEqual({ found: ['structure', 'detail'] });
    expect(vi.mocked(reportError).mock.calls.map(([, , step]) => step)).toEqual(['export_trace_survived']);
  });
});

describe('useSavedFileCheck results', () => {
  const blob = () => exportOf(savedPlain);
  const blobWithThumbnail = () => exportOf(savedWithThumbnail);
  // Everything after the hook's first await is settled promises, so one event-loop turn runs it out.
  const settle = () => act(async () => { await drainPromises(); });
  // A saved export whose read waits for release(): the older export is still being read when a newer one arrives.
  const heldExport = () => new HeldFile(savedWithThumbnail as Uint8Array<ArrayBuffer>, 'saved.pdf');
  // After release the older effect reads, then starts its real check, which is the last call so far.
  const olderCheckFinished = async (calls: number) => {
    await settle();
    expect(runSavedFileCheck).toHaveBeenCalledTimes(calls);
    await act(async () => { await vi.mocked(runSavedFileCheck).mock.results[calls - 1].value; });
    await settle();
  };

  // A rendered hook whose export can change under it, as it does when the person edits and exports again.
  function mount(first: Blob | null, announce?: (message: string) => void) {
    const pdfDocument = original.doc;
    const heldBytes = toBuffer(originalBytes);
    const gate: CheckGate = createCheckGate();
    const seen = { state: { status: 'idle' } as SavedFileCheckState, detailsSurvived: [] as string[] };
    function Probe({ saved }: { saved: Blob | null }) {
      const result = useSavedFileCheck({
        gate, pdfDocument, originalBytes: heldBytes, saved, boxes: [], deletedWords: [], picturePages: [],
        announce, detailEdits: {} as never, detailRows: [], uncounted: [], skipped: [],
      });
      seen.state = result.state;
      seen.detailsSurvived = result.detailsSurvived;
      return null;
    }
    const container = document.createElement('div');
    act(() => render(<Probe saved={first} />, container));
    // The export saves the copy, then asks the check about it.
    const verdicts: Promise<CheckVerdict>[] = [];
    const check = (saved: Blob, onProgress: (fraction: number) => void = () => {}) => { const v = gate.verify(saved, onProgress); verdicts.push(v); return v; };
    if (first) void check(first); // reason: each test awaits the state the check leaves
    const exportAgain = async (saved: Blob | null) => {
      await act(() => render(<Probe saved={saved} />, container));
      if (saved) void check(saved); // reason: as above
    };
    return { seen, exportAgain, verdicts, check };
  }

  beforeEach(() => {
    vi.mocked(reportError).mockClear();
    vi.mocked(runSavedFileCheck).mockClear();
    vi.spyOn(console, 'error');
  });
  afterEach(() => vi.restoreAllMocks());

  it('does not let a slow check for an old export overwrite the result of the newer export', async () => {
    const announce = vi.fn();
    const older = heldExport();
    const { seen, exportAgain } = mount(older, announce);
    await act(async () => { await older.started; });
    await exportAgain(blob());
    await waitUntil(() => seen.state.status === 'done');
    const newer = seen.state;
    expect(newer).toMatchObject({ status: 'done' });

    older.release();
    await olderCheckFinished(2);
    expect(seen.state).toBe(newer);
    expect(seen.detailsSurvived).toEqual([]);
    expect(announce).not.toHaveBeenCalled();
  });

  it('shows nothing once the export goes stale, even when its check finishes afterwards', async () => {
    const announce = vi.fn();
    const pending = heldExport();
    const { seen, exportAgain } = mount(pending, announce);
    await act(async () => { await pending.started; });
    expect(seen.state.status).toBe('checking');
    await exportAgain(null);
    expect(seen.state.status).toBe('idle');

    pending.release();
    await olderCheckFinished(1);
    expect(seen.state.status).toBe('idle');
    expect(seen.detailsSurvived).toEqual([]);
    expect(announce).not.toHaveBeenCalled();
  });

  it('keeps the check of an export that starts in the same render the last one went stale (Remove it, PDK-179)', async () => {
    const { seen, exportAgain, check } = mount(blob());
    await waitUntil(() => seen.state.status === 'done');
    // Remove it edits, which drops the saved copy, and its re-export asks for the check before that render's effects run.
    const again = blob();
    let verdict: Promise<CheckVerdict> | undefined;
    await act(async () => {
      verdict = check(again);
      await exportAgain(null);
    });
    expect(await verdict).toBe('clean');
    await settle();
    expect(seen.state.status).toBe('done');
  });

  it('passes the check\'s progress through to the export (PDK-179)', async () => {
    const { seen, check } = mount(null);
    const saved = blob();
    const fractions: number[] = [];
    await act(async () => { await check(saved, (fraction) => fractions.push(fraction)); });
    expect(seen.state.status).toBe('done');
    expect(fractions.at(-1)).toBe(1);
  });

  it('says so, reports it, and holds the copy, when even one trace survives the export', async () => {
    const announce = vi.fn();
    const { seen, verdicts } = mount(blobWithThumbnail(), announce);
    await waitUntil(() => seen.detailsSurvived.length > 0);
    expect(await verdicts[0]).toEqual({ found: ['detail'] });
    expect(seen.detailsSurvived).toEqual(['Page pictures']);
    expect(announce).toHaveBeenCalledWith(DETAILS_SURVIVED_ANNOUNCEMENT('Page pictures'));
    expect(reportError).toHaveBeenCalledWith('redact', expect.any(Error), 'export_trace_survived');
  });

  it('tells in the report whether the saved file has the held file\'s size, since both sizes are banded', async () => {
    const { seen } = mount(blobWithThumbnail(), vi.fn());
    await waitUntil(() => seen.detailsSurvived.length > 0);
    const reported = vi.mocked(reportError).mock.calls[0][1] as { facts: Record<string, unknown> };
    expect(reported.facts.same_size).toBe(false);
  });

  it('stays quiet when no trace survives', async () => {
    const announce = vi.fn();
    const { seen } = mount(blob(), announce);
    await waitUntil(() => seen.state.status === 'done');
    await settle();
    expect(seen.state.status).toBe('done');
    expect(announce).not.toHaveBeenCalled();
    expect(reportError).not.toHaveBeenCalled();
  });
});
