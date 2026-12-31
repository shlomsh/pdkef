import { render } from 'preact';
import { PDFArray, PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPdfLib } from '#lib/pdf/pdfLib.js';
import PdfHighlightTool from './PdfHighlightTool.tsx';
import { englishHighlightMessages as t } from './messages.ts';
import '../../test/support/realPdfjs.ts';
import { installToolHarness, type ToolHarness } from '../../test/harness/toolHarness.ts';
import { answerNetwork } from '../../test/support/network.ts';
import { waitUntil } from '../../test/support/waitUntil.ts';
import { setInputFiles } from '../../test/support/setInputFiles.js';
import { onAction, resetActionTrailForTests } from '#lib/telemetry/actionTrail.ts';
import type { ActionName } from '#lib/telemetry/errorReportSchema.ts';
import { loadDraft, saveDraft } from '#lib/drafts/draftStore.ts';
import { DRAFT_SCHEMA_VERSION } from '#editor/registry/draftValidation.ts';
import { buildHighlightedPdf } from '../../test/support/highlightedPdf.js';

vi.mock('#lib/drafts/draftStore.ts', { spy: true });
const { loadDraft: realLoadDraft } = await vi.importActual<typeof import('#lib/drafts/draftStore.ts')>('#lib/drafts/draftStore.ts');

answerNetwork();

let container: HTMLElement | null = null;
let harness: ToolHarness;

beforeEach(() => { harness = installToolHarness({ trackIndexedDb: true }); });

afterEach(async () => {
  if (container) {
    act(() => render(null, container!));
    container.remove();
    container = null;
  }
  await harness.settle();
  harness.restore();
  resetActionTrailForTests();
});

async function openPdf(name: string): Promise<void> {
  const { PDFDocument } = await getPdfLib();
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.addPage([612, 792]);
  const file = new File([(await doc.save()) as BlobPart], name, { type: 'application/pdf' });
  container = document.createElement('div');
  document.body.appendChild(container);
  act(() => render(<PdfHighlightTool />, container!));
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  await act(async () => { setInputFiles(input, [file]); });
  await waitUntil(() => expect(container!.querySelector('[data-fullscreen-toggle]')).not.toBeNull(), { timeout: 4000 });
}

describe('PdfHighlightTool', () => {
  it('opens on the empty sheet that asks for a PDF', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(<PdfHighlightTool />, container!));
    expect(container.querySelector('[data-empty-state]')).not.toBeNull();
    expect(container.textContent).toContain(t.emptyMessage);
  });

  it('renders the table it is given, with English for the keys it leaves out', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(<PdfHighlightTool messages={{ emptyMessage: 'X-MARK' }} />, container!));
    expect(container.textContent).toContain('X-MARK');
    expect(container.textContent).not.toContain(t.emptyMessage);
    expect(t.fullscreen.label).toBe('Read full screen');
  });

  it('takes one PDF at a time', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(<PdfHighlightTool />, container!));
    const inputs = [...container.querySelectorAll<HTMLInputElement>('input[type="file"]')];
    expect(inputs.length).toBeGreaterThan(0);
    for (const input of inputs) expect(input.multiple).toBe(false);
  });

  it('records no undo when there is nothing to undo', async () => {
    await openPdf('plain.pdf');
    const heard: ActionName[] = [];
    const stop = onAction((name) => heard.push(name));
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    });
    stop();
    expect(heard).not.toContain('undo');
  });

  it('exports each highlight once after saved work that read it from the file is restored', async () => {
    // fake-indexeddb hands bytes back from Node's realm, which pdf.js refuses under jsdom (a browser has one realm).
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the stored bytes are copied into jsdom's realm
    vi.mocked(loadDraft).mockImplementation(async (tool) => {
      const record = await realLoadDraft(tool);
      return record?.fileBytes ? { ...record, fileBytes: Uint8Array.from(new Uint8Array(record.fileBytes as ArrayBuffer)).buffer } : record;
    });
    const fileBytes = Uint8Array.from(await buildHighlightedPdf({ lines: [{ text: 'hello' }], highlights: [{ line: 'hello' }] })).buffer;
    const element = { id: 'h1', type: 'highlight', pageIndex: 0, left: 10, top: 10, width: 30, height: 3, color: '#FFF34D', bands: [{ left: 0, top: 0, width: 100, height: 100 }] };
    expect(await saveDraft('highlight-pdf', { fileName: 'marked.pdf', fileType: 'application/pdf', fileBytes, elements: [element], extra: { readBack: true }, schemaVersion: DRAFT_SCHEMA_VERSION })).toBe(true);
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(<PdfHighlightTool />, container!));
    const button = () => Array.from(container!.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('Download'));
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
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: puts the real store back
    vi.mocked(loadDraft).mockImplementation(realLoadDraft);
  });
});
