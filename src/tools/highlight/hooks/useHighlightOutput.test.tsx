import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getPdfLib } from '#lib/pdf/pdfLib.js';
import { useHighlightOutput } from './useHighlightOutput.ts';

const file = new File([new Uint8Array(10)], 'book.pdf', { type: 'application/pdf' });

describe('useHighlightOutput download', () => {
  let root: HTMLElement;
  let api: ReturnType<typeof useHighlightOutput>;
  let bytes: ArrayBuffer;
  let pageTurns: Record<number, 1 | 2 | 3>;
  const saved: string[] = [];
  const onClick = (event: Event) => {
    const link = event.target as HTMLAnchorElement;
    if (!link.download) return;
    event.preventDefault(); // jsdom would try to navigate to the blob: url
    saved.push(link.download);
  };
  function Probe() {
    api = useHighlightOutput(file, 0, { bytes: () => bytes.slice(0), pages: 1, elements: [], pageTurns }, () => {});
    return null;
  }
  beforeEach(async () => {
    const { PDFDocument } = await getPdfLib();
    const doc = await PDFDocument.create();
    doc.addPage([200, 300]);
    bytes = new Uint8Array(await doc.save()).buffer;
    pageTurns = {};
    saved.length = 0;
    document.body.click(); // a new test starts from a new tap (onePerTap.ts)
    document.addEventListener('click', onClick);
    root = document.createElement('div');
    act(() => render(<Probe />, root));
  });
  afterEach(() => {
    document.removeEventListener('click', onClick);
    act(() => render(null, root));
  });

  it('two taps while the file is being made save it once, for the later tap', async () => {
    const both = [api.download(), api.download()];
    expect(await Promise.all(both)).toEqual([null, 'highlighted_book.pdf']);
    expect(saved).toEqual(['highlighted_book.pdf']);
  });

  // PDK-243: a failed Download showed the person nothing.
  it('says a download failed until the next one', async () => {
    const good = bytes;
    bytes = new ArrayBuffer(1);
    await act(async () => { expect(await api.download()).toBeNull(); });
    expect(api.downloadFailed).toBe(true);
    expect(api.downloadFailure).toBeNull();
    bytes = good;
    await act(async () => { await api.download(); });
    expect(api.downloadFailed).toBe(false);
  });

  it('names a shortage of memory as the reason (PDK-163)', async () => {
    Object.defineProperty(pageTurns, '0', { enumerable: true, get: () => { throw new RangeError('Array buffer allocation failed'); } });
    await act(async () => { expect(await api.download()).toBeNull(); });
    expect(api.downloadFailure).toContain('ran out of memory. Your file is 10 B');
  });
});
