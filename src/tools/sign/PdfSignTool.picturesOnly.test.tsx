import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import PdfSignTool from './PdfSignTool.tsx';
import { installToolHarness, type ToolHarness } from '../../test/harness/toolHarness.ts';
import { setInputFiles } from '../../test/support/setInputFiles.js';
import { waitUntil } from '../../test/support/waitUntil.ts';
import { drainPromises } from '../../test/support/drainPromises.ts';
import { sourceIdForBytes } from '#lib/drafts/draftSourceId.ts';
import { serveFonts } from '#editor/adapters/pdf/fontServer.test-helper.ts';
import '../../test/support/realPdfjs.ts';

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
  const text = new TextDecoder('latin1').decode(await doc.save({ useObjectStreams: false })).replace(/^%PDF-\d\.\d/, '%PDF-');
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

serveFonts();

describe('PdfSignTool, a file only pictures can stand in for', () => {
  let harness: ToolHarness;
  let container: HTMLElement;
  const noticeDialog = () => document.querySelector<HTMLDialogElement>('dialog[aria-labelledby="sign-pictures-only-title"]');
  const noticeOpen = () => noticeDialog()?.hasAttribute('open') === true;

  beforeEach(() => {
    harness = installToolHarness();
    window.history.pushState({}, '', '?next=0');
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    document.body.innerHTML = '';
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

  it('says so in the approved words for such a file, and not for a normal one', async () => {
    await open(await brokenPdf(), 'no-version.pdf');
    await waitUntil(noticeOpen);
    const notice = noticeDialog()!;
    expect(notice.querySelector('h3')?.textContent).toBe('This PDF can only be used as pictures');
    expect(notice.textContent).toContain("You can still fill and sign it, and what you add stays real text. The pages themselves become pictures, so their text can't be selected or searched.");
    expect(Array.from(notice.querySelectorAll('button')).map((b) => b.textContent?.trim())).toEqual(expect.arrayContaining(['Continue', 'Choose another file']));

    act(() => render(null, container));
    container.remove();
    const normal = new Uint8Array(await (await PDFDocument.create().then(async (d) => { d.addPage([300, 400]); return d.save(); }))) as Uint8Array<ArrayBuffer>;
    await open(normal, 'normal.pdf');
    await waitUntil(() => query(container, '[data-file-identity]'));
    await drainPromises();
    expect(noticeOpen()).toBe(false);
  });

  it('Escape continues, and field detection never starts or reports', async () => {
    await open(await brokenPdf(), 'no-version.pdf');
    await waitUntil(noticeOpen);
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    await waitUntil(() => noticeDialog()?.hasAttribute('open') === false);
    await drainPromises();
    expect(container.querySelector('[data-workspace]')).not.toBeNull();
    // Held for good: neither a result nor a failure, and nothing sent about it.
    expect(harness.beacons().map((b) => (b.payload as { name?: string } | undefined)?.name)).not.toContain('sign_form_detection');
    expect(container.textContent).not.toMatch(/couldn't check|could not check/i);
  });

  it('Choose another file runs the shell Replace', async () => {
    await open(await brokenPdf(), 'no-version.pdf');
    await waitUntil(noticeOpen);
    await press('Choose another file');
    // The shell's own Replace: it asks before the picker, since the open file would be left.
    await waitUntil(() => document.querySelector('dialog[aria-labelledby="confirm-replace-title"]')?.hasAttribute('open') === true);
  });

  it('after Continue the export is signed from the picture copy, real text on page 1, and the id stays the original file', async () => {
    const bytes = await brokenPdf();
    await open(bytes, 'no-version.pdf');
    await waitUntil(noticeOpen);
    await press('Continue');

    const text = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('Text'))!;
    await act(async () => { text.click(); });
    const overlay = query<HTMLElement>(container, '[data-page-overlay]');
    overlay.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 800, right: 600, bottom: 800, x: 0, y: 0, toJSON: () => {} });
    await act(async () => { overlay.dispatchEvent(new MouseEvent('click', { clientX: 100, clientY: 100, bubbles: true })); });
    const field = query<HTMLTextAreaElement>(container, '[data-editor-text-input]');
    await act(async () => {
      field.value = 'Signed Here';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('blur', { bubbles: true }));
    });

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
      const options = { data: out.slice(), useWorkerFetch: false, isEvalSupported: false };
      const task = getDocument(options);
      const pdf = await task.promise;
      expect(pdf.numPages).toBe(2);
      const content = await (await pdf.getPage(1)).getTextContent();
      const found = content.items.map((i) => ('str' in i ? i.str : '')).join('').replace(/\s+/g, ' ');
      expect(found).toContain('Signed Here');
      expect(found).not.toContain('Printed line'); // the page itself became a picture
      await task.destroy();
    } finally {
      document.removeEventListener('click', onClick, true);
    }

    // Identity: recents and the draft stay keyed to the original file's bytes, never the rebuilt copy.
    const originalId = await sourceIdForBytes(bytes.buffer.slice(0));
    await waitUntil(() => harness.recents().length > 0);
    expect(harness.recents().map((entry) => entry.id)).toEqual([originalId]);
  });
});
