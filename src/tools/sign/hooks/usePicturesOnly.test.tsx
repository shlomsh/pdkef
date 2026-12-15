// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { usePicturesOnly } from './usePicturesOnly.ts';
import * as rebuildModule from '../lib/rebuildAsPicturePdf.ts';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import '../../../test/support/realPdfjs.ts';

// The real hook over real files: a file pdf.js opens and pdf-lib cannot parse (header without a version), and a normal one.

async function build(cut: boolean): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  doc.addPage([200, 300]);
  const saved = await doc.save({ useObjectStreams: false });
  const text = new TextDecoder('latin1').decode(saved);
  const out = Uint8Array.from(cut ? text.replace(/^%PDF-\d\.\d/, '%PDF-') : text, (c) => c.charCodeAt(0));
  return out.buffer as ArrayBuffer;
}
const open = async (bytes: ArrayBuffer) => getDocument({ data: new Uint8Array(bytes.slice(0)), useWorkerFetch: false }).promise;

type Hook = ReturnType<typeof usePicturesOnly>;
const seen: { latest: Hook | null; first: Hook | null } = { latest: null, first: null };
function Probe({ bytes, doc }: { bytes: ArrayBuffer | null; doc: PDFDocumentProxy | null }) {
  const hook = usePicturesOnly(bytes, doc);
  seen.first ??= hook;
  seen.latest = hook;
  return null;
}

describe('usePicturesOnly', () => {
  const container = document.createElement('div');
  afterEach(() => {
    act(() => render(null, container));
    vi.restoreAllMocks();
    seen.latest = null;
    seen.first = null;
  });
  const mount = (bytes: ArrayBuffer | null, doc: PDFDocumentProxy | null) => act(() => { render(<Probe bytes={bytes} doc={doc} />, container); });

  it('settles when a second pdf.js document arrives for the same bytes while the check runs', async () => {
    const bytes = await build(true);
    const a = await open(bytes);
    const b = await open(bytes);
    mount(bytes, a);
    mount(bytes, b);
    await waitUntil(() => expect(seen.latest!.reading).toBe('unreadable'));
  });

  it('starts no rebuild before Continue, and exportBytes is null until then', async () => {
    const rebuild = vi.spyOn(rebuildModule, 'rebuildAsPicturePdf');
    const bytes = await build(true);
    mount(bytes, await open(bytes));
    await waitUntil(() => expect(seen.latest!.reading).toBe('unreadable'));
    expect(await seen.latest!.exportBytes(bytes)).toBeNull();
    await drainPromises();
    expect(rebuild).not.toHaveBeenCalled();

    await act(async () => { seen.latest!.accept(); });
    const rebuilt = await seen.latest!.exportBytes(bytes);
    expect(rebuild).toHaveBeenCalledTimes(1);
    expect(new TextDecoder('latin1').decode(new Uint8Array(rebuilt!, 0, 5))).toBe('%PDF-');
    expect((await PDFDocument.load(rebuilt!)).getPageCount()).toBe(1);
  });

  it('a normal file never waits for a rebuild and never starts one', async () => {
    const rebuild = vi.spyOn(rebuildModule, 'rebuildAsPicturePdf');
    const bytes = await build(false);
    mount(bytes, await open(bytes));
    await waitUntil(() => expect(seen.latest!.reading).toBe('readable'));
    await act(async () => { seen.latest!.accept(); });
    expect(await seen.latest!.exportBytes(bytes)).toBeNull();
    expect(rebuild).not.toHaveBeenCalled();
  });

  it('an exportBytes held from an older render still answers for the newer bytes', async () => {
    const normal = await build(false);
    mount(normal, await open(normal));
    await waitUntil(() => expect(seen.latest!.reading).toBe('readable'));
    const stale = seen.latest!.exportBytes;

    const broken = await build(true);
    mount(broken, await open(broken));
    await waitUntil(() => expect(seen.latest!.reading).toBe('unreadable'));
    await act(async () => { seen.latest!.accept(); });
    const rebuilt = await stale(broken);
    expect(rebuilt).not.toBeNull();
    expect((await PDFDocument.load(rebuilt!)).getPageCount()).toBe(1);
  });
});
