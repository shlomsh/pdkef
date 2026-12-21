import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFName } from '@cantoo/pdf-lib';
import PdfRedactTool from './PdfRedactTool.tsx';
import { installToolHarness, type ToolHarness } from '../../test/harness/toolHarness.ts';
import { buildPdf } from '../../test/support/redactCheckPdfs.test-helper.ts';
import { setInputFiles } from '../../test/support/setInputFiles.js';
import { waitUntil } from '../../test/support/waitUntil.ts';
import '../../test/support/realPdfjs.ts';
import { pdfLibCannotParse } from '../../test/support/pdfLibCannotParse.ts';

// A file pdf.js opens and pdf-lib cannot parse is saved as pictures. This is the whole flow, with the real
// export and the real pdf.js; the same flow ran in Chromium (d30462d7d), moved here to stay under the browser-test record.

const query = <T extends Element = HTMLElement>(root: ParentNode, selector: string) => {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`Expected ${selector}`);
  return found;
};
const settleUntil = (description: string, ready: () => boolean) => waitUntil(ready).catch(() => { throw new Error(`Timed out waiting for ${description}`); });

describe('PdfRedactTool, a file that can only be saved as pictures', () => {
  let harness: ToolHarness;
  let container: HTMLElement;
  const downloads: { name: string; href: string }[] = [];
  const recordDownload = (event: Event) => {
    const link = (event.target as Element | null)?.closest?.('a[download]') as HTMLAnchorElement | null;
    if (link) downloads.push({ name: link.download, href: link.href });
  };

  beforeEach(() => {
    harness = installToolHarness();
    downloads.length = 0;
    document.addEventListener('click', recordDownload, { capture: true });
  });
  afterEach(() => {
    document.removeEventListener('click', recordDownload, { capture: true });
    act(() => render(null, container));
    container.remove();
    harness.restore();
  });

  it('says so at open, keeps the file on Escape, and Download saves it as pictures first time', async () => {
    // pdf.js opens it, pdf-lib throws.
    const broken = pdfLibCannotParse(await buildPdf([1, 2, 3, 4, 5].map((n) => ({ lines: [`page ${n}`] })), { useObjectStreams: false })) as Uint8Array<ArrayBuffer>;
    await expect(PDFDocument.load(broken.slice())).rejects.toThrow();

    const noticeDialog = () => document.querySelector<HTMLDialogElement>('dialog[aria-labelledby="redact-pictures-only-title"]');
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => { render(<PdfRedactTool />, container); });
    await waitUntil(() => query(container, 'input[type="file"]'));
    await act(async () => { setInputFiles(query<HTMLInputElement>(container, 'input[type="file"]'), [new File([broken], 'no-version.pdf', { type: 'application/pdf' })]); });
    await waitUntil(() => query(container, '.redact-draw-area'));
    const drawArea = query(container, '.redact-draw-area');
    // jsdom has no layout: give the page the box a browser would.
    drawArea.getBoundingClientRect = () => ({ left: 0, top: 0, width: 500, height: 1000, right: 500, bottom: 1000, x: 0, y: 0, toJSON() {} }) as DOMRect;

    // jsdom does not open a dialog's `open` on its own: showModal() is what the notice calls.
    await settleUntil('the pictures-only notice', () => noticeDialog()?.hasAttribute('open') === true);
    const notice = noticeDialog()!;
    expect(notice.querySelector('h3')?.textContent).toBe('This PDF can only be saved as pictures');
    expect(Array.from(notice.querySelectorAll('button')).map((b) => b.textContent?.trim())).toEqual(expect.arrayContaining(['Continue', 'Choose another file']));

    // Escape counts as Continue: the dialog closes and the file stays open.
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    await settleUntil('the notice to close', () => noticeDialog()?.hasAttribute('open') === false);
    expect(container.querySelector('.redact-draw-area')).toBe(drawArea);
    expect(container.querySelector('[data-workspace]')).not.toBeNull();

    expect(query(container, '[data-details-unavailable]').textContent).toBe('Not available for this file.');

    const toolbarButton = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')).find((b) => b.textContent?.includes(label));
    await act(async () => { toolbarButton('Blackout')!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); });
    await act(async () => { drawArea.dispatchEvent(new MouseEvent('mousedown', { clientX: 50, clientY: 200, bubbles: true })); });
    await act(async () => { drawArea.dispatchEvent(new MouseEvent('mousemove', { clientX: 200, clientY: 500, bubbles: true })); });
    await act(async () => { window.dispatchEvent(new MouseEvent('mouseup')); });
    expect(query(container, '[data-redact-count]').textContent).toBe('Saves with 1 box');
    await act(async () => { toolbarButton('Download')!.click(); });
    // PDK-179: the box leaves "page 1" in sight, so the check holds the copy before it downloads; the way on lets it go.
    await settleUntil('the hold or a failure', () => container.querySelector('[data-redact-hold]') !== null || container.textContent!.includes('Could not export') || container.textContent!.includes('The download stopped.'));
    expect(downloads).toEqual([]);
    await act(async () => { query(container, '[data-redact-hold-anyway]').click(); });
    await settleUntil('the download or a failure', () => downloads.length === 1 || container.textContent!.includes('Could not export') || container.textContent!.includes('The download stopped.'));
    expect(container.textContent).not.toContain('Could not export');
    expect(container.textContent).not.toContain('The download stopped.');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    // Detected at open, so no export-time offer.
    expect(document.querySelector('dialog[aria-labelledby="redact-pictures-title"]')?.hasAttribute('open') ?? false).toBe(false);
    expect(noticeDialog()?.hasAttribute('open') ?? false).toBe(false);
    expect(downloads.map((d) => d.name)).toEqual(['redacted_no-version.pdf']);

    const saved = await harness.blobForUrl(downloads[0].href)!.arrayBuffer();
    const out = await PDFDocument.load(saved);
    expect(out.getPageCount()).toBe(5);
    for (const page of out.getPages()) {
      expect(page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict).keys()).toHaveLength(1);
    }
  });
});
