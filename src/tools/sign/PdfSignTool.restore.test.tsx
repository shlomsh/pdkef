import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFArray, PDFDocument, PDFName, rgb } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist';
import PdfSignTool from './PdfSignTool.tsx';
import { installToolHarness, type ToolHarness } from '../../test/harness/toolHarness.ts';
import { waitUntil } from '../../test/support/waitUntil.ts';
import { resetMaintenanceEventsForTests } from '#lib/telemetry/maintenanceTelemetry.ts';
import { loadDraft, saveDraft } from '#lib/drafts/draftStore.ts';
import '../../test/support/realPdfjs.ts';
import { DRAFT_SCHEMA_VERSION } from '#editor/registry/draftValidation.ts';
import { buildHighlightedPdf } from '../../test/support/highlightedPdf.js';
// The chunks a restore loads lazily, loaded up front so a test's clock measures the open, not the load.
import '#editor/comments/importAnnotations.ts';
import '#lib/pdf/pdfLib.js';
import '#lib/pdf/loadPdfPages.ts';
import './lib/pdfLibReadable.ts';
import './lib/fields/detectFormFields.ts';

// PDK-145: saved work reopens while pdf.js takes its time over the document, or never answers. Only the worker edge
// is held; the draft store, the load, the readability check, the field detector and the telemetry run for real.

vi.mock('pdfjs-dist', { spy: true });
vi.mock('#lib/drafts/draftStore.ts', { spy: true });
const { loadDraft: realLoadDraft } = await vi.importActual<typeof import('#lib/drafts/draftStore.ts')>('#lib/drafts/draftStore.ts');
const { getDocument: realGetDocument } = await vi.importActual<typeof import('pdfjs-dist')>('pdfjs-dist');

// One page with a printed comb of nine cells, which the real detector finds.
const combForm = async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const rule = 792 * 0.8 - 7;
  const line = (x0: number, y0: number, x1: number, y1: number) => page.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, thickness: 0.5, color: rgb(0, 0, 0) });
  line(61, rule, 61 + 9 * 20, rule);
  for (let tooth = 0; tooth <= 9; tooth += 1) line(61 + tooth * 20, rule, 61 + tooth * 20, rule + 7);
  return (await doc.save()).slice().buffer as ArrayBuffer;
};

describe('Sign reopening saved work while the pdf.js document is missing (PDK-145)', () => {
  let container: HTMLDivElement;
  let harness: ToolHarness;
  /** The worker's answer: until it resolves, no loading task hands over a document. */
  let answer: PromiseWithResolvers<void>;
  /** Resolves when pdf.js is first asked to open the file. */
  let asked: PromiseWithResolvers<void>;
  /** Whether the worker says it has the file's data; false is a worker that never says anything. */
  let workerReports: boolean;
  /** Resolves once the load has heard the worker has the data. */
  let received: PromiseWithResolvers<void>;

  beforeEach(async () => {
    harness = installToolHarness({ trackIndexedDb: true });
    resetMaintenanceEventsForTests();
    window.history.pushState({}, '', '?next=0');
    answer = Promise.withResolvers<void>();
    asked = Promise.withResolvers<void>();
    workerReports = false;
    received = Promise.withResolvers<void>();
    // fake-indexeddb hands the bytes back from Node's realm, which pdf.js refuses under jsdom (a browser has one realm).
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the stored bytes are copied into jsdom's realm
    vi.mocked(loadDraft).mockImplementation(async (tool) => {
      const record = await realLoadDraft(tool);
      return record?.fileBytes ? { ...record, fileBytes: new Uint8Array(record.fileBytes).slice().buffer } : record;
    });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real file makes the worker answer late or never, so the loading task's promise is held
    vi.mocked(getDocument).mockImplementation(((source: Parameters<typeof getDocument>[0]) => {
      const task = realGetDocument(source);
      asked.resolve();
      const held = {
        promise: answer.promise.then(() => task.promise),
        destroy: () => task.destroy(),
        set onProgress(heard: ((data: unknown) => void) | null) {
          if (workerReports && heard) task.onProgress = (data: unknown) => { heard(data); received.resolve(); };
        },
      };
      return held as unknown as ReturnType<typeof getDocument>;
    }) as typeof getDocument);
    expect(await saveDraft('sign', { fileName: 'form.pdf', fileType: 'application/pdf', fileBytes: await combForm(), elements: [], extra: {} })).toBe(true);
  });

  afterEach(async () => {
    vi.useRealTimers();
    act(() => render(null, container));
    container.remove();
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('data-draft-hint');
    await harness.settle();
    harness.restore();
    vi.restoreAllMocks();
    window.history.pushState({}, '', '/');
  });

  /** Everything recorded about the field check: how it ended, and any error report, which a check that never started sends too. */
  const fieldChecks = async () => {
    await harness.flush();
    const ended = (harness.usageEvents() as unknown as { name: string; properties: Record<string, unknown> }[])
      .filter((event) => event.name === 'sign_form_detection')
      .map((event) => event.properties);
    return [...ended, ...harness.reports().filter((report) => 'area' in report && report.area === 'sign_form_detection')];
  };
  const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const slowCard = () => container.querySelector<HTMLElement>('[data-slow-open]');

  async function reopen() {
    // Before the mount, so the grace period and the slow-open limit are both on the clock the test moves.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'], shouldAdvanceTime: true });
    document.documentElement.setAttribute('data-draft-hint', '1'); // what the page's pre-paint script does
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => { render(<PdfSignTool />, container); });
    await act(async () => { await asked.promise; });
  }

  const workspace = () => container.querySelector('[data-workspace]');

  it.each([
    ['the worker never answers', false, 'reader', 'PDkef is still loading the part that reads PDFs. Your file is fine and stays on your device. Reload to try again.'],
    ['the worker has the file and never finishes with it', true, 'file', 'This is taking longer than usual. Still opening it.'],
  ] as const)('%s: the slow-open card is all there is, and no field check is claimed', async (_name, reports, why, words) => {
    workerReports = reports;
    await reopen();
    if (reports) await act(async () => { await received.promise; });
    await advance(1_600);
    expect(slowCard()).toBeNull();
    expect(await fieldChecks()).toEqual([]);

    await advance(20_000);
    expect(slowCard()?.dataset.slowOpen).toBe(why);
    expect(slowCard()?.textContent).toContain(words);
    expect(document.documentElement.hasAttribute('data-draft-hint')).toBe(false); // the card is not hidden with the page
    expect(workspace()).toBeNull();
    expect(await fieldChecks()).toEqual([]);
  });

  // The likely source of the December records (PDK-145): the old wiring counted a protected file as a check that never started.
  it('a file with a password: its own card with Unlock, and no field check is claimed', async () => {
    const locked = await PDFDocument.create();
    locked.addPage();
    locked.encrypt({ userPassword: 'open', ownerPassword: 'owner' });
    expect(await saveDraft('sign', { fileName: 'locked.pdf', fileType: 'application/pdf', fileBytes: (await locked.save()).slice().buffer as ArrayBuffer, elements: [], extra: {} })).toBe(true);
    await reopen();
    await act(async () => { answer.resolve(); });
    await waitUntil(() => container.querySelector('[data-needs-unlock]') !== null, { timeout: 3000, dueFakeTimers: true });
    await advance(25_000);
    const card = container.querySelector('[data-needs-unlock]');
    expect(card?.textContent).toContain('This PDF has a password');
    expect(card?.querySelector('[data-unlock]')).not.toBeNull();
    expect(document.documentElement.hasAttribute('data-draft-hint')).toBe(false); // the card is not hidden with the page
    expect(slowCard()).toBeNull();
    expect(await fieldChecks()).toEqual([]);
  });

  it('a document that arrives after 1.5 s: the fields are offered, with nothing recorded before it', async () => {
    await reopen();
    await advance(5_000);
    expect(await fieldChecks()).toEqual([]);

    await act(async () => { answer.resolve(); });
    // In short acts: a render asked for inside an act waits for that act to end.
    await waitUntil(() => workspace() !== null, { timeout: 2000, dueFakeTimers: true });
    // With the Text tool armed, a printed field is outlined once the check has found it.
    const text = Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.includes('Text'))!;
    await act(async () => { text.click(); });
    await waitUntil(() => container.querySelector('[data-page-overlay] [aria-hidden="true"]') !== null, { timeout: 2000, dueFakeTimers: true });
    expect(await fieldChecks()).toEqual([{ outcome: 'success', field_count_bucket: 'one_to_five', page_kind: 'vector' }]);
  });
});

describe('Sign exporting restored work that was read out of the file', () => {
  let container: HTMLDivElement;
  let harness: ToolHarness;

  beforeEach(() => {
    harness = installToolHarness({ trackIndexedDb: true });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the stored bytes are copied into jsdom's realm
    vi.mocked(loadDraft).mockImplementation(async (tool) => {
      const record = await realLoadDraft(tool);
      return record?.fileBytes ? { ...record, fileBytes: new Uint8Array(record.fileBytes).slice().buffer } : record;
    });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: puts the real pdf.js back
    vi.mocked(getDocument).mockImplementation(realGetDocument);
  });

  afterEach(async () => {
    act(() => render(null, container));
    container.remove();
    await harness.settle();
    harness.restore();
    vi.restoreAllMocks();
  });

  it('holds each highlight once', async () => {
    const fileBytes = Uint8Array.from(await buildHighlightedPdf({ lines: [{ text: 'hello' }], highlights: [{ line: 'hello' }] })).buffer;
    const element = { id: 'h1', type: 'highlight', pageIndex: 0, left: 10, top: 10, width: 30, height: 3, color: '#FFF34D', bands: [{ left: 0, top: 0, width: 100, height: 100 }] };
    expect(await saveDraft('sign', { fileName: 'marked.pdf', fileType: 'application/pdf', fileBytes, elements: [element], extra: { readBack: true }, schemaVersion: DRAFT_SCHEMA_VERSION })).toBe(true);
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => { render(<PdfSignTool />, container); });
    const button = () => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('Download'));
    await waitUntil(() => expect(button()?.disabled).toBe(false), { timeout: 4000 });
    await act(async () => { button()!.click(); });
    await waitUntil(() => expect(harness.createdBlobs().some((blob) => blob.type === 'application/pdf')).toBe(true), { timeout: 4000 });
    const blob = harness.createdBlobs().find((made) => made.type === 'application/pdf')!;
    const bytes = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(blob);
    });
    const out = await PDFDocument.load(bytes);
    expect(out.getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray)?.size()).toBe(1);
  });
});
