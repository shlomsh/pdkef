import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import PdfSignTool from './PdfSignTool.tsx';
import { installToolHarness, type ToolHarness } from '../../test/harness/toolHarness.ts';
import { setInputFiles } from '../../test/support/setInputFiles.js';
import { waitUntil } from '../../test/support/waitUntil.ts';
import { drainPromises } from '../../test/support/drainPromises.ts';
import { sourceIdForBytes } from '#lib/drafts/draftSourceId.ts';
import { serveFonts } from '#editor/adapters/pdf/fontServer.test-helper.ts';
import { loadDraft } from '#lib/drafts/draftStore.ts';
import * as rebuildModule from './lib/rebuildAsPicturePdf.ts';
import './lib/pdfLibReadable.ts';
import { getPdfLib } from '#lib/pdf/pdfLib.js';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import * as textItemsModule from '#lib/pdf/pdfTextItems.ts';
import '../../test/support/realPdfjs.ts';
import { pdfLibCannotParse } from '../../test/support/pdfLibCannotParse.ts';

// A file pdf.js opens and pdf-lib cannot parse (its header has no version). Sign says so at open, rebuilds it as
// pictures once the person continues, and signs from that copy. The real pdf.js, pdf-lib and export run.

const query = <T extends Element = HTMLElement>(root: ParentNode, selector: string) => {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`Expected ${selector}`);
  return found;
};

async function brokenPdf(): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 400]);
  page.drawText('Printed line', { x: 40, y: 300, size: 14, font: await doc.embedFont(StandardFonts.Helvetica) });
  doc.addPage([300, 400]);
  return pdfLibCannotParse(await doc.save({ useObjectStreams: false })) as Uint8Array<ArrayBuffer>;
}

serveFonts();
vi.mock('#lib/drafts/draftStore.ts', { spy: true });

describe('PdfSignTool, a file only pictures can stand in for', () => {
  // The first test paid for loading pdf.js, pdf-lib and the probe on a slow CI runner and timed out (CI, 2026-12-15);
  // load them once here, under the hook's own time limit, so each test measures only its own work.
  beforeAll(async () => {
    await Promise.all([getPdfLib(), getPdfjs()]);
  });

  let harness: ToolHarness;
  let container: HTMLElement;
  const noticeDialog = () => document.querySelector<HTMLDialogElement>('dialog[aria-labelledby="sign-pictures-only-title"]');
  const noticeOpen = () => noticeDialog()?.hasAttribute('open') === true;

  beforeEach(() => {
    harness = installToolHarness({ trackIndexedDb: true });
    window.history.pushState({}, '', '?next=0');
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    act(() => render(null, container));
    container.remove();
    document.body.innerHTML = '';
    // A save still in flight would land in the next test's store (seen once in check:push as a second recent).
    await harness.settle();
    harness.restore();
    window.history.pushState({}, '', '/');
  });

  async function open(bytes: Uint8Array<ArrayBuffer>, name: string) {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => { render(<PdfSignTool />, container); });
    await waitUntil(() => query(container, 'input[type="file"]'));
    await act(async () => { setInputFiles(query<HTMLInputElement>(container, 'input[type="file"]'), [new File([bytes], name, { type: 'application/pdf' })]); });
    await waitUntil(() => query(container, '[data-page-overlay]'));
  }
  const press = (label: string) => act(async () => {
    (Array.from(document.querySelectorAll<HTMLButtonElement>('dialog button')).find((b) => b.textContent?.trim() === label))!.click();
  });

  it('says so in the approved words for such a file', async () => {
    await open(await brokenPdf(), 'no-version.pdf');
    await waitUntil(noticeOpen);
    const notice = noticeDialog()!;
    expect(notice.querySelector('h3')?.textContent).toBe('This PDF can only be used as pictures');
    expect(notice.textContent).toContain("You can still fill and sign it, and what you add stays real text. The pages themselves become pictures, so their text can't be selected or searched.");
    expect(Array.from(notice.querySelectorAll('button')).map((b) => b.textContent?.trim())).toEqual(expect.arrayContaining(['Continue', 'Choose another file']));
  });

  it('says nothing for a normal file', async () => {
    const normal = new Uint8Array(await (await PDFDocument.create().then(async (d) => { d.addPage([300, 400]); return d.save(); }))) as Uint8Array<ArrayBuffer>;
    await open(normal, 'normal.pdf');
    await waitUntil(() => query(container, '[data-file-identity]'));
    await drainPromises();
    expect(noticeOpen()).toBe(false);
  });

  it('Escape continues, and field detection never starts or reports', async () => {
    const readItems = vi.spyOn(textItemsModule, 'readTextItems');
    const rebuild = vi.spyOn(rebuildModule, 'rebuildAsPicturePdf');
    await open(await brokenPdf(), 'no-version.pdf');
    await waitUntil(noticeOpen);
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    await waitUntil(() => noticeDialog()?.hasAttribute('open') === false);
    await drainPromises();
    expect(container.querySelector('[data-workspace]')).not.toBeNull();
    // Held for good: neither a result nor a failure, and nothing sent about it.
    expect(harness.beacons().map((b) => (b.payload as { name?: string } | undefined)?.name)).not.toContain('sign_form_detection');
    expect(container.textContent).not.toMatch(/couldn't check|could not check/i);
    // The detector itself never read a page (a spy that observes, not a wording match that could pass vacuously).
    expect(readItems).not.toHaveBeenCalled();
    // Escape counts as accepting: the rebuild starts and the export signs from the picture copy.
    expect(rebuild).toHaveBeenCalledTimes(1);
    await placeText('Escaped In');
    expect(await saveAndRead()).toContain('Escaped In');
  });

  it('Choose another file runs the shell Replace', async () => {
    await open(await brokenPdf(), 'no-version.pdf');
    await waitUntil(noticeOpen);
    await press('Choose another file');
    // The shell's own Replace: it asks before the picker, since the open file would be left.
    await waitUntil(() => document.querySelector('dialog[aria-labelledby="confirm-replace-title"]')?.hasAttribute('open') === true);
  });

  async function placeText(value: string) {
    const text = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('Text'))!;
    await act(async () => { text.click(); });
    const overlay = query<HTMLElement>(container, '[data-page-overlay]');
    overlay.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 800, right: 600, bottom: 800, x: 0, y: 0, toJSON: () => {} });
    await act(async () => { overlay.dispatchEvent(new MouseEvent('click', { clientX: 100, clientY: 100, bubbles: true })); });
    const field = query<HTMLTextAreaElement>(container, '[data-editor-text-input]');
    await act(async () => {
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('blur', { bubbles: true }));
    });
  }

  /** Presses Save and returns the page-1 text of what was saved (page count checked), read by the real pdf.js. */
  async function saveAndRead(): Promise<string> {
    const served = Promise.withResolvers<string>();
    const onClick = (event: Event) => {
      const link = event.target as HTMLAnchorElement;
      if (link.tagName !== 'A' || !link.download) return;
      event.preventDefault();
      served.resolve(link.href);
    };
    document.addEventListener('click', onClick, true);
    try {
      await act(async () => { query<HTMLButtonElement>(container, 'button[title*="Save"]').click(); });
      const blob = harness.blobForUrl(await served.promise)!;
      const out = new Uint8Array(await blob.arrayBuffer());
      await PDFDocument.load(out.slice()); // pdf-lib reads the export
      const task = getDocument({ data: out.slice(), useWorkerFetch: false });
      const pdf = await task.promise;
      expect(pdf.numPages).toBe(2);
      const content = await (await pdf.getPage(1)).getTextContent();
      await task.destroy();
      return content.items.map((i) => ('str' in i ? i.str : '')).join('').replace(/\s+/g, ' ');
    } finally {
      document.removeEventListener('click', onClick, true);
    }
  }

  it('after Continue the export is signed from the picture copy, real text on page 1, and the id stays the original file', async () => {
    const rebuild = vi.spyOn(rebuildModule, 'rebuildAsPicturePdf');
    const bytes = await brokenPdf();
    await open(bytes, 'no-version.pdf');
    await waitUntil(noticeOpen);
    await press('Continue');
    await waitUntil(() => expect(rebuild).toHaveBeenCalledTimes(1));
    await placeText('Signed Here');
    const found = await saveAndRead();
    expect(found).toContain('Signed Here');
    expect(found).not.toContain('Printed line'); // the page itself became a picture
    expect(rebuild).toHaveBeenCalledTimes(1);

    // Identity: recents and the draft stay keyed to the original file's bytes, never the rebuilt copy.
    const originalId = await sourceIdForBytes(bytes.buffer.slice(0));
    const rebuilt = await (rebuild.mock.results[0]!.value as Promise<Uint8Array>);
    const rebuiltId = await sourceIdForBytes(rebuilt.slice().buffer);
    await waitUntil(() => harness.recents().length > 0);
    const ids = harness.recents().map((entry) => entry.id);
    expect(ids).toContain(originalId);
    expect(ids).not.toContain(rebuiltId);
  });

  it('a normal file is exported without a rebuild, and detection does run on it', async () => {
    const rebuild = vi.spyOn(rebuildModule, 'rebuildAsPicturePdf');
    const readItems = vi.spyOn(textItemsModule, 'readTextItems');
    const doc = await PDFDocument.create();
    doc.addPage([300, 400]);
    doc.addPage([300, 400]);
    await open(new Uint8Array(await doc.save()) as Uint8Array<ArrayBuffer>, 'normal.pdf');
    await waitUntil(() => expect(readItems).toHaveBeenCalled());
    await placeText('Plain Signed');
    expect(await saveAndRead()).toContain('Plain Signed');
    expect(rebuild).not.toHaveBeenCalled();
    expect(noticeOpen()).toBe(false);
  });

  it('restoring saved work on such a file shows the notice, rebuilds nothing until Continue, then exports', async () => {
    const bytes = await brokenPdf();
    await open(bytes, 'no-version.pdf');
    await waitUntil(noticeOpen);
    await press('Continue');
    await placeText('Kept Text');
    let stored = '';
    await waitUntil(() => {
      void harness.storedDraft('sign').then((draft) => { stored = JSON.stringify(draft); });
      return stored.includes('Kept Text');
    });

    act(() => render(null, container));
    container.remove();
    const rebuild = vi.spyOn(rebuildModule, 'rebuildAsPicturePdf');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: fake-indexeddb clones with Node's structuredClone, so a restored draft's bytes are a Node-realm ArrayBuffer that fails the shipped pdf.js's `instanceof ArrayBuffer` in jsdom ('Invalid PDF binary data'); the real read runs and its bytes are copied into jsdom's realm, then pdf.js parses them for real.
    vi.mocked(loadDraft).mockImplementation(async (...args) => {
      const real = await vi.importActual<typeof import('#lib/drafts/draftStore.ts')>('#lib/drafts/draftStore.ts');
      const record = await real.loadDraft(...args);
      return record && { ...record, fileBytes: new Uint8Array(record.fileBytes as ArrayBuffer).slice().buffer };
    });
    // The draft restores itself on mount: no file is picked.
    container = document.createElement('div');
    document.body.appendChild(container);
    // Fake timers from before the mount, so the speculative export's 1.5 s wait is one we advance past.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => { render(<PdfSignTool />, container); });
    await waitUntil(noticeOpen, { dueFakeTimers: true });
    await waitUntil(() => query(container, '[data-page-overlay]'), { dueFakeTimers: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    vi.useRealTimers();
    await drainPromises();
    expect(noticeOpen()).toBe(true);
    expect(rebuild).not.toHaveBeenCalled();

    await press('Continue');
    expect(await saveAndRead()).toContain('Kept Text');
    expect(rebuild).toHaveBeenCalledTimes(1);
  });
});
