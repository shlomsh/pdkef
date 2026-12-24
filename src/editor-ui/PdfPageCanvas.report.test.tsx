import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

import { fakePdfDocument } from '../test/support/fakePdfJs.ts';
import { drainPromises } from '../test/support/drainPromises.ts';
import PdfPageCanvas from './PdfPageCanvas.tsx';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';

const page = (renderPage: () => unknown) => ({
  rotate: 0,
  getViewport: () => ({ width: 12, height: 34 }),
  render: renderPage,
  cleanup: vi.fn(),
});
const documentOf = (p: object) => fakePdfDocument({ numPages: 7, getPage: async () => p, loadingTask: { destroyed: false } });
const reported = () => vi.mocked(reportError).mock.calls.map(([, error]) => error as Error);

describe('PdfPageCanvas reports', () => {
  let host: HTMLElement;
  beforeEach(() => {
    vi.mocked(reportError).mockClear();
    vi.spyOn(console, 'error');
    host = document.createElement('div');
    document.body.appendChild(host);
  });
  afterEach(() => {
    act(() => render(null, host));
    host.remove();
    vi.restoreAllMocks();
  });

  it('says how many pages the document had when a page fails to render', async () => {
    const doc = documentOf(page(() => ({ promise: Promise.reject(new Error('bad content stream')), cancel: vi.fn() })));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no 2D context, and this case needs one to reach the render
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
    act(() => render(<PdfPageCanvas pdfDocument={doc} pageNum={1} />, host));
    await act(drainPromises);
    const [error] = reported();
    expect(error.name).toBe('EditorDrawPageFailed');
    expect(diagnosisOf(error)?.facts).toMatchObject({ pages: '2_10', failed_with: 'Error' });
    expect((error as Error & { cause: Error }).cause.message).toBe('bad content stream');
  });

  it('reports a page with no canvas once, with the size it tried, when no one is told', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser out of room for canvases cannot be provoked in a test
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const doc = documentOf(page(() => { throw new Error('never drawn'); }));
    act(() => render(<PdfPageCanvas pdfDocument={doc} pageNum={1} />, host));
    await act(drainPromises);
    act(() => render(<PdfPageCanvas pdfDocument={doc} pageNum={2} />, host));
    await act(drainPromises);
    const errors = reported();
    expect(errors.map((e) => e.name)).toEqual(['PageCanvasRefused']);
    expect(diagnosisOf(errors[0])?.facts).toEqual({ bytes: 'unknown', softer: false, width_px: 12, height_px: 34, dpr: window.devicePixelRatio, pages: '2_10' });
  });

  it('keeps handing Redact the refusal, with the richer facts', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser out of room for canvases cannot be provoked in a test
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const doc = documentOf(page(() => { throw new Error('never drawn'); }));
    const failed = vi.fn();
    act(() => render(<PdfPageCanvas pdfDocument={doc} pageNum={1} onPaintFailed={failed} />, host));
    await act(drainPromises);
    expect(failed.mock.calls[0][0].name).toBe('PageCanvasRefused');
    expect(reported().map((e) => e.name)).toEqual(['PageCanvasRefused']);
    expect(diagnosisOf(reported()[0])?.facts).toMatchObject({ width_px: 12, height_px: 34, pages: '2_10' });
  });
});
