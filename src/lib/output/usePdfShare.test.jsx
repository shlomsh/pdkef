import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockNativeFileShare } from '../../test/support/mockFileShare.js';
import { usePdfShare } from './usePdfShare.js';
import { reportError } from '../telemetry/errorReport.ts';

vi.mock('../telemetry/errorReport.ts', { spy: true });

function Harness({ apiRef }) {
  apiRef.current = usePdfShare();
  return null;
}

describe('usePdfShare sharePrepared', () => {
  let container;
  let apiRef;
  let nativeShare;

  beforeEach(() => {
    nativeShare = mockNativeFileShare();
    container = document.createElement('div');
    document.body.appendChild(container);
    apiRef = { current: null };
    act(() => {
      render(<Harness apiRef={apiRef} />, container);
    });
  });

  afterEach(() => {
    nativeShare.restore();
    container.remove();
  });

  it('shares only the files, so Save to Files on iOS writes the PDF and nothing beside it', async () => {
    act(() => {
      apiRef.current.prepare(new Blob(['%PDF-1.4'], { type: 'application/pdf' }), 'signed.pdf');
    });
    let result;
    await act(async () => {
      result = await apiRef.current.sharePrepared();
    });
    expect(result.status).toBe('shared');
    expect(nativeShare.share).toHaveBeenCalledTimes(1);
    const payload = nativeShare.share.mock.calls[0][0];
    expect(Object.keys(payload)).toEqual(['files']);
    expect(payload.files.map((f) => f.name)).toEqual(['signed.pdf']);
  });

  it('prepares a PNG as image/png, not as a PDF', async () => {
    act(() => {
      apiRef.current.prepare(new Blob(['png'], { type: 'image/png' }), 'redacted_photo.png');
    });
    expect(apiRef.current.shareReady).toBe(true);
    await act(async () => { await apiRef.current.sharePrepared(); });
    const [file] = nativeShare.share.mock.calls[0][0].files;
    expect([file.name, file.type]).toEqual(['redacted_photo.png', 'image/png']);
  });

  it('names a share the browser refuses, and says nothing when the person cancels', async () => {
    act(() => {
      apiRef.current.prepare(new Blob(['%PDF-1.4'], { type: 'application/pdf' }), 'signed.pdf');
    });
    vi.mocked(reportError).mockClear();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.share, a rejected sheet is the cancelled case
    nativeShare.share.mockRejectedValueOnce(new DOMException('no', 'AbortError'));
    await act(async () => { await apiRef.current.sharePrepared(); });
    expect(reportError).not.toHaveBeenCalled();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.share, a rejected sheet is the refused case
    nativeShare.share.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'));
    await act(async () => { await apiRef.current.sharePrepared(); });
    expect(reportError).toHaveBeenCalledWith('pdf_tool_run', expect.objectContaining({ name: 'ShareRefused' }), 'share_files');
  });

  function prepareSignedPdf() {
    act(() => {
      apiRef.current.prepare(new Blob(['%PDF-1.4'], { type: 'application/pdf' }), 'signed.pdf');
    });
  }

  it('opens the native sheet once when Share is tapped twice before the first settles', async () => {
    prepareSignedPdf();
    let finishFirst;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.share, a held share promise stands for the open sheet
    nativeShare.share.mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }));

    let first;
    let second;
    await act(async () => {
      first = apiRef.current.sharePrepared();
      second = apiRef.current.sharePrepared();
    });
    expect(nativeShare.share).toHaveBeenCalledTimes(1);
    expect(await second).toEqual({ status: 'unavailable' });

    await act(async () => {
      finishFirst();
      expect((await first).status).toBe('shared');
    });

    // The guard lifts once the sheet closes, so a later tap shares again.
    await act(async () => {
      await apiRef.current.sharePrepared();
    });
    expect(nativeShare.share).toHaveBeenCalledTimes(2);
  });

  it('reports a dismissed share sheet as canceled, with the rejection attached', async () => {
    prepareSignedPdf();
    const abort = new DOMException('Share canceled', 'AbortError');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.share, a rejected sheet is the dismissed case
    nativeShare.share.mockRejectedValueOnce(abort);

    let result;
    await act(async () => {
      result = await apiRef.current.sharePrepared();
    });
    expect(result).toEqual({ status: 'canceled', error: abort });
  });

  it('reports any other share failure as an error', async () => {
    prepareSignedPdf();
    const denied = new DOMException('Permission denied', 'NotAllowedError');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.share, a rejected sheet is the denied case
    nativeShare.share.mockRejectedValueOnce(denied);

    let result;
    await act(async () => {
      result = await apiRef.current.sharePrepared();
    });
    expect(result).toEqual({ status: 'error', error: denied });
  });
});

describe('usePdfShare download', () => {
  it('fails a loop that starts one download per file, and allows one per tap', () => {
    const container = document.createElement('div');
    const apiRef = { current: null };
    act(() => { render(<Harness apiRef={apiRef} />, container); });
    const names = [];
    const record = (event) => { if (event.target.download) { names.push(event.target.download); event.preventDefault(); } };
    document.addEventListener('click', record);
    try {
      const blob = new Blob(['x']);
      document.body.click();
      apiRef.current.download(blob, 'page-1.png');
      expect(() => apiRef.current.download(blob, 'page-2.png')).toThrow('second download');
      document.body.click();
      apiRef.current.download(blob, 'again.png');
      expect(names).toEqual(['page-1.png', 'again.png']);
    } finally {
      document.removeEventListener('click', record);
      document.body.click();
      act(() => { render(null, container); });
    }
  });
});

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';

describe.each([
  ['in Safari on an iPhone', `${IPHONE} Version/17.5 Mobile/15E148 Safari/604.1`, false],
  ['opened from the iPhone Home Screen', `${IPHONE} Mobile/15E148`, true],
])('usePdfShare %s', (_where, UA, standalone) => {
  let container;
  let apiRef;
  let nativeShare;
  let createSpy;
  let clicked;
  const onClick = (event) => {
    clicked.push(event.target.download);
    event.preventDefault();
  };

  beforeEach(() => {
    document.body.click(); // a tap of this case's own, so the last case's download does not count against it
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's user agent is fixed per file, an iPhone one stands for Safari there
    Object.defineProperty(navigator, 'userAgent', { value: UA, configurable: true });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.standalone, which only iOS sets
    Object.defineProperty(navigator, 'standalone', { value: standalone, configurable: true });
    nativeShare = mockNativeFileShare();
    createSpy = vi.spyOn(URL, 'createObjectURL');
    clicked = [];
    document.body.addEventListener('click', onClick);
    container = document.createElement('div');
    document.body.appendChild(container);
    apiRef = { current: null };
    act(() => {
      render(<Harness apiRef={apiRef} />, container);
    });
  });

  afterEach(() => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: removes the iPhone user agent set above, restoring jsdom's own
    delete navigator.userAgent;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: removes the flag set above
    delete navigator.standalone;
    document.body.removeEventListener('click', onClick);
    createSpy.mockRestore();
    nativeShare.restore();
    container.remove();
  });

  it('downloads a PDF as a plain file under its own name, and still shares it as a PDF', async () => {
    const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
    act(() => {
      apiRef.current.prepare(blob, 'signed.pdf');
    });
    act(() => apiRef.current.download(blob, 'signed.pdf'));
    expect(clicked).toEqual(['signed.pdf']);
    const [linked] = createSpy.mock.calls[0];
    expect([linked.type, linked.size]).toEqual(['application/octet-stream', blob.size]);
    await act(async () => { await apiRef.current.sharePrepared(); });
    expect(nativeShare.share.mock.calls[0][0].files[0].type).toBe('application/pdf');
  });
});
