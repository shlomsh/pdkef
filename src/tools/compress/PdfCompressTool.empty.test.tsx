// forced: a Chrome 108 user agent, which a real browser cannot be told to report; it only matters to the old-browser notice
// @vitest-environment-options {"userAgent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36"}
import { render, type ComponentProps } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import PdfCompressTool from './PdfCompressTool.tsx';
import * as compressLib from './lib/compress.js';
import * as compressImageLib from './lib/compressImage.js';
import * as imagesLib from './lib/compressImages.js';
import { installToolHarness, type ToolHarness } from '../../test/harness/toolHarness.ts';
import { setInputFiles } from '../../test/support/setInputFiles.js';
import { drainPromises } from '../../test/support/drainPromises.ts';
import { waitUntil } from '../../test/support/waitUntil.ts';
import { reportDocumentOpened } from '#lib/telemetry/browserTrail.ts';
import { resetScreen, setScreen } from '../../test/support/screen.ts';

vi.mock('./lib/compressImages.js', { spy: true });
vi.mock('#lib/telemetry/browserTrail.ts', { spy: true });
vi.mock('./lib/compress.js', { spy: true });
vi.mock('./lib/compressImage.js', { spy: true });

const NEWER_NOTICE = 'or newer to open PDFs';

describe('PdfCompressTool with nothing picked, and with a pick that needs no engine', () => {
  let container: HTMLDivElement;
  let harness: ToolHarness;

  beforeEach(() => {
    harness = installToolHarness({ trackIndexedDb: true });
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(async () => {
    act(() => render(null, container));
    container.remove();
    await harness.settle();
    harness.restore();
  });

  // The dropzone's input, kept for the whole test: a second pick through it takes the no-confirm path a window drop takes.
  let fileInput: HTMLInputElement;
  const mount = (props: ComponentProps<typeof PdfCompressTool> = {}) => {
    act(() => {
      render(<PdfCompressTool {...props} />, container);
    });
    fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  };
  const pick = async (...files: File[]) => {
    await act(async () => {
      setInputFiles(fileInput, files);
    });
    await act(async () => { await drainPromises(); });
  };
  const loaded = () => container.querySelector('[data-compress-status]');
  const photo = (name: string) => new File([new Uint8Array(3000)], name, { type: 'image/jpeg' });
  async function textPdf(name: string) {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]).drawText('Quarterly report', { x: 50, y: 700, size: 12 });
    return new File([await doc.save()], name, { type: 'application/pdf' });
  }

  it('renders the initial file dropper zone', () => {
    mount();

    const dropzone = container.querySelector('[data-dropzone]');
    expect(dropzone).not.toBeNull();
    expect(dropzone!.textContent).toContain('Drop a PDF or image here');
  });

  it('shows no loaded layout until a file is loaded', () => {
    mount();
    expect(container.querySelector('[data-compress-status]')).toBeNull();
  });

  const heading = () => container.querySelector('[data-output-heading]');
  const done = () => waitUntil(() => expect(loaded()?.getAttribute('data-compress-status')).toBe('done'));

  it('the loaded state is the name and preview, the controls, Download, then Replace file, with the run counter and no file card', async () => {
    mount();
    await pick(await textPdf('order.pdf'));
    await done();
    const layout = container.querySelector('[data-compress-run]')!;
    const kids = Array.from(layout.children).filter((kid) => !kid.matches('[data-result-notes]'));
    expect(kids).toHaveLength(4);
    expect(kids[0].firstElementChild?.matches('[data-output-heading]')).toBe(true);
    expect(kids[0].querySelector('[data-result]')).not.toBeNull();
    expect(kids[1].hasAttribute('data-controls')).toBe(true);
    expect(kids[2].hasAttribute('data-result-action')).toBe(true);
    expect(kids[3].querySelector('[data-replace-line]')).not.toBeNull();
    expect(layout.lastElementChild).toBe(kids[3]);
    expect(container.querySelector('[data-tool-shell]')).toBeNull();
    expect(layout.getAttribute('data-compress-run')).toBe('1');
  });

  it('below 1024px the name leads in the first row with Download, once, and not over the preview', async () => {
    setScreen({ width: 390, height: 844 });
    try {
      mount();
      await pick(new File([new Uint8Array(150_000)], 'photo.png', { type: 'image/png' }));
      await waitUntil(() => expect(container.querySelector('[data-quiet-download]')).not.toBeNull());
      expect(container.querySelectorAll('[data-output-heading]')).toHaveLength(1);
      expect(loaded()!.querySelector('[data-output-heading]')).toBeNull();
      expect(heading()!.closest('[data-sticky-top]')!.querySelector('[data-quiet-download]')).not.toBeNull();
    } finally {
      resetScreen();
    }
  });

  it('a photo is named with the extension it downloads with', async () => {
    mount();
    await pick(new File([new Uint8Array(150_000)], 'photo.png', { type: 'image/png' }));
    expect(heading()!.textContent).toContain('photo-compressed.jpg');
  });

  describe('the old browser notice', () => {
    it('stays off a photo, which never loads pdf.js', async () => {
      mount();
      await pick(photo('photo.jpg'));
      expect(loaded()).not.toBeNull();
      expect(container.textContent).not.toContain(NEWER_NOTICE);
    });

    it('still names the version for a PDF', async () => {
      mount();
      await pick(await textPdf('doc.pdf'));
      expect(loaded()).not.toBeNull();
      expect(container.textContent).toContain('needs Chrome 109 or newer');
    });
  });

  it('an image has no note, and reserves no lines for one', async () => {
    mount();
    await pick(photo('photo.jpg'));
    expect(loaded()).not.toBeNull();
    expect(container.querySelector('[data-compress-note]')).toBeNull();
  });

  it('rejects a file that is not a PDF, JPG or PNG', async () => {
    mount();
    await pick(new File(['plain text'], 'notes.txt', { type: 'text/plain' }));

    const hint = container.querySelector('[role="status"]');
    expect(hint).not.toBeNull();
    expect(hint!.textContent).toContain('notes.txt');
    expect(hint!.textContent).toContain('not a PDF, JPG or PNG');

    // Rejecting doesn't load a file, so the dropzone is still showing.
    expect(container.querySelector('[data-dropzone]')).not.toBeNull();
    expect(imagesLib.compressPdfImages).not.toHaveBeenCalled();
    expect(compressLib.compressPdf).not.toHaveBeenCalled();
    expect(compressImageLib.compressImageToTarget).not.toHaveBeenCalled();
  });

  it('a single photo after a batch goes back to the single-photo view, and each is counted as one opened document', async () => {
    const [a, solo] = [photo('a.jpg'), photo('solo.jpg')];
    const counted = () => vi.mocked(reportDocumentOpened).mock.calls.map(([, file]) => (file === a ? 'a' : file === solo ? 'solo' : 'other'));
    mount();
    await pick(a, photo('b.jpg'));
    expect(container.querySelector('[data-compress-batch]')).not.toBeNull();
    expect(counted()).toEqual(['a']);
    await pick(solo);
    expect(counted()).toEqual(['a', 'solo']);
    expect(container.querySelector('[data-compress-batch]')).toBeNull();
    expect(container.querySelector('[data-result]')).not.toBeNull();
  });
});
