// @vitest-environment jsdom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { buildPdf, openOriginal } from '../../../test/support/redactCheckPdfs.test-helper.ts';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import type { RedactState } from '../state/redactState.ts';
import useReadAhead from './useReadAhead.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

let readAll = false;
function Harness({ state }: { state: RedactState }) {
  readAll = useReadAhead(state);
  return null;
}

describe('useReadAhead', () => {
  let container: HTMLDivElement;
  let close: () => Promise<void>;
  let doc: PDFDocumentProxy;
  let getPage: MockInstance<PDFDocumentProxy['getPage']>;

  beforeEach(async () => {
    const opened = await openOriginal(await buildPdf([{ lines: ['one'] }, { lines: ['two'] }, { lines: ['three'] }]), PDFJS_WASM_URL);
    doc = opened.doc;
    close = opened.close as () => Promise<void>;
    getPage = vi.spyOn(doc, 'getPage');
    container = document.createElement('div');
  });
  afterEach(async () => {
    act(() => { render(null, container); });
    vi.restoreAllMocks();
    await close();
  });

  /** The document as the editor holds it. Its page count is said, not built: three real pages stand for a long file. */
  const show = ({ numPages = 51, marks = 1, at = 'idle' }: { numPages?: number; marks?: number; at?: string } = {}) => act(() => {
    const state = { document: { pdfDocument: doc, numPages }, edits: { elements: Array(marks).fill({}) }, save: { at } } as unknown as RedactState;
    render(h(Harness, { state }), container);
  });
  const pagesRead = () => getPage.mock.calls.map(([page]) => page);

  it('reads every page of a long file with a mark on it, once', async () => {
    show();
    await waitUntil(() => pagesRead().length === 3);
    expect(pagesRead()).toEqual([1, 2, 3]);
    await waitUntil(() => readAll);
    // It stays so beside a save, and says nothing about a short file.
    show({ at: 'making' });
    expect(readAll).toBe(true);
  });

  it('waits for a mark, a long file and no save, and stops where it is when a save starts', async () => {
    const idle: (() => void)[] = [];
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no idle callback, and the test has to choose the moment
    vi.stubGlobal('requestIdleCallback', (moment: () => void) => idle.push(moment));
    show({ marks: 0 });
    show({ numPages: 50 });
    show({ at: 'making' });
    show();
    await waitUntil(() => idle.length === 1);
    idle[0]!();
    await waitUntil(() => idle.length === 2);
    show({ at: 'making' });
    idle[1]!();
    // The next one to ask for a page is the test.
    await doc.getPage(3);
    expect(pagesRead()).toEqual([1, 3]);
    vi.unstubAllGlobals();
  });

  it('goes straight on to the first page not read yet after a save', async () => {
    const idle: (() => void)[] = [];
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no idle callback, and the test has to choose the moment
    vi.stubGlobal('requestIdleCallback', (moment: () => void) => idle.push(moment));
    show();
    await waitUntil(() => idle.length === 1);
    idle[0]!();
    await waitUntil(() => idle.length === 2);
    show({ at: 'making' });
    show();
    await waitUntil(() => idle.length === 3);
    idle[2]!();
    await waitUntil(() => idle.length === 4);
    expect(pagesRead()).toEqual([1, 2]);
    vi.unstubAllGlobals();
  });

  it('leaves a page that fails to the check, which reports it', async () => {
    vi.mocked(reportError).mockClear();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a page that fails to read once cannot be provoked from a real file
    getPage.mockRejectedValueOnce(new Error('worker gone'));
    show();
    await waitUntil(() => pagesRead().length === 3);
    expect(pagesRead()).toEqual([1, 2, 3]);
    expect(reportError).not.toHaveBeenCalled();
  });
});
