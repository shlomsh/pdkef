import { render } from 'preact';
import { useReducer } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildPdf } from '../../../test/support/redactCheckPdfs.test-helper.ts';
import { pointAtLegacyWorker } from '../../../test/support/realPdfjs.ts';
import useRedactExport from './useRedactExport.ts';
import { redactImage } from '../lib/redactImage.ts';
import { applyPageEdits } from '../lib/applyPageEdits.js';
import { sendHandoff } from '#lib/handoff/sendHandoff.ts';
import { buildRedactedFile } from '../lib/buildRedactedFile.ts';
import { exportTrace } from '../lib/exportTrace.ts';
import RedactPicturesDialog from '../components/RedactPicturesDialog.tsx';
import { redactReducer, type RedactAction } from '../state/redactState.ts';
import { initialRedactStateFromPreferences } from '../lib/initialRedactState.ts';
import { englishRedactMessages as t } from '../messages.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { reportSave, reportUnfinishedSave } from '../lib/saveEvent.ts';
import { reportSlowSave } from '../lib/slowSave.ts';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { pdfLibCannotParse } from '../../../test/support/pdfLibCannotParse.ts';

vi.mock('../lib/redactImage.ts', { spy: true });
vi.mock('../lib/applyPageEdits.js', { spy: true });
vi.mock('../lib/buildRedactedFile.ts', { spy: true });
vi.mock('../lib/exportTrace.ts', { spy: true });
vi.mock('#lib/handoff/sendHandoff.ts', { spy: true });
vi.mock('#lib/telemetry/errorReport.ts', { spy: true });
vi.mock('../lib/slowSave.ts', { spy: true });
vi.mock('../lib/saveEvent.ts', { spy: true });

const box = { id: 'b1', type: 'blackout' as const, pageIndex: 0, left: 10, top: 10, width: 20, height: 20 };

describe('useRedactExport output name', () => {
  let container = document.createElement('div');
  let outputFileName = '';
  let picture: string | null = null;
  let dispatchAction: (action: RedactAction) => void = () => {};

  function Probe() {
    const [state, dispatch] = useReducer(redactReducer, undefined, initialRedactStateFromPreferences);
    dispatchAction = dispatch;
    ({ outputFileName, picture } = useRedactExport({ pageLimit: 1024 ** 3,
      state,
      dispatch,
      setAnnouncement: () => {},
      setNeedsUnlock: () => {},
      getFileBytes: () => null,
    }));
    return null;
  }

  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    container = document.createElement('div');
  });

  function open(name: string, type = 'application/pdf') {
    document.body.appendChild(container);
    act(() => render(<Probe />, container));
    act(() => dispatchAction({
      type: 'FILE_INITIALIZED',
      file: new File(['x'], name, { type }),
      restored: false,
      elements: [],
      past: [],
      carried: undefined,
      brush: { mode: 'box', size: 12 },
      activeColor: '#ffffff',
      activeBlurStrength: 0.3,
    }));
  }

  it('names the output redacted_ plus the file name before any box exists', () => {
    open('secret.pdf');
    expect(outputFileName).toBe('redacted_secret.pdf');
  });

  it('does not chain the prefix onto a name that already carries it', () => {
    open('redacted_secret.pdf');
    expect(outputFileName).toBe('redacted_secret.pdf');
  });

  it.each([
    ['a PNG', 'photo.png', 'image/png', 'redacted_photo.png'],
    ['a JPG', 'photo.jpg', 'image/jpeg', 'redacted_photo.jpg'],
  ])('keeps %s a picture in its name', (_label, name, type, expected) => {
    open(name, type);
    expect(outputFileName).toBe(expected);
    expect(picture).toBe(type);
  });
});

describe('useRedactExport of a picture', () => {
  let container = document.createElement('div');
  let api: ReturnType<typeof useRedactExport>;
  let dispatchAction: (action: RedactAction) => void = () => {};
  const pictureBytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3]).buffer;

  const said: string[] = [];
  function Probe({ bytes }: { bytes: ArrayBuffer | null }) {
    const [state, dispatch] = useReducer(redactReducer, undefined, initialRedactStateFromPreferences);
    dispatchAction = dispatch;
    api = useRedactExport({ pageLimit: 1024 ** 3, state, dispatch, setAnnouncement: (message) => said.push(message), setNeedsUnlock: () => {}, getFileBytes: () => bytes });
    return null;
  }

  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    container = document.createElement('div');
    vi.mocked(redactImage).mockClear();
    vi.mocked(applyPageEdits).mockClear();
    vi.mocked(sendHandoff).mockClear();
    said.length = 0;
  });

  async function openPicture(elements: typeof box[] = [box]) {
    document.body.appendChild(container);
    act(() => render(<Probe bytes={pictureBytes} />, container));
    act(() => dispatchAction({
      type: 'FILE_INITIALIZED',
      file: new File(['x'], 'photo.png', { type: 'image/png' }),
      restored: false,
      elements,
      past: [],
      carried: undefined,
      brush: { mode: 'box', size: 12 },
      activeColor: '#ffffff',
      activeBlurStrength: 0.3,
    }));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot decode a picture; redactImage itself is browser-tested
    vi.mocked(redactImage).mockImplementation(async () => new Blob(['painted'], { type: 'image/png' }));
  }

  it('builds the export with redactImage on the source bytes, never applyPageEdits', async () => {
    await openPicture();
    await act(async () => { await api.requestHandoff('compress'); });
    expect(redactImage).toHaveBeenCalledTimes(1);
    const [source, elements] = vi.mocked(redactImage).mock.calls[0]!;
    expect(source.type).toBe('image/png');
    expect(Array.from(new Uint8Array(source.bytes)), 'the source picture\'s bytes').toEqual(Array.from(new Uint8Array(pictureBytes)));
    expect(elements).toEqual([box]);
    expect(applyPageEdits).not.toHaveBeenCalled();
  });

  it('hands the export on, not the source: its bytes, image/png, and Compress lands on /compress-image/', async () => {
    await openPicture();
    await act(async () => { await api.requestHandoff('compress'); });
    expect(sendHandoff).toHaveBeenCalledTimes(1);
    const [target, payload, options] = vi.mocked(sendHandoff).mock.calls[0]!;
    expect(target).toBe('compress');
    const sent = payload as { fileName: string; fileType: string; fileBytes: ArrayBuffer };
    expect(sent.fileName).toBe('redacted_photo.png');
    expect(sent.fileType).toBe('image/png');
    expect(new TextDecoder().decode(sent.fileBytes)).toBe('painted');
    expect(options?.href).toBe('/compress-image/');
  });

  it('hands Make it a PDF the painted picture, landing on Image to PDF\'s own page', async () => {
    await openPicture();
    await act(async () => { await api.requestHandoff('image-to-pdf'); });
    expect(sendHandoff).toHaveBeenCalledTimes(1);
    const [target, payload, options] = vi.mocked(sendHandoff).mock.calls[0]!;
    expect(target).toBe('image-to-pdf');
    const sent = payload as { fileName: string; fileType: string; fileBytes: ArrayBuffer };
    expect(sent.fileName).toBe('redacted_photo.png');
    expect(sent.fileType).toBe('image/png');
    expect(new TextDecoder().decode(sent.fileBytes), 'the redacted picture, never the source').toBe('painted');
    expect(options?.href).toBeUndefined();
  });

  it('never hands a picture to Sign, which takes PDFs only', async () => {
    await openPicture();
    await act(async () => { await api.requestHandoff('sign'); });
    expect(sendHandoff).not.toHaveBeenCalled();
    expect(redactImage, 'refused before any export is made').not.toHaveBeenCalled();
  });

  it('says picture, not PDF, when there is nothing to save yet', async () => {
    await openPicture([]);
    await act(async () => { await api.handleSavePdf('download'); });
    expect(said).toEqual([t.picture.drawFirst]);
    expect(t.picture.drawFirst).not.toBe(t.drawFirst);
  });
});

describe('useRedactExport hand-offs of a PDF', () => {
  let container = document.createElement('div');
  let api: ReturnType<typeof useRedactExport>;
  let handoffFailed = false;
  let dispatchAction: (action: RedactAction) => void = () => {};
  const sourceBytes = new TextEncoder().encode('%PDF-source').buffer;

  function Probe() {
    const [state, dispatch] = useReducer(redactReducer, undefined, initialRedactStateFromPreferences);
    dispatchAction = dispatch;
    handoffFailed = state.handoffFailed;
    api = useRedactExport({ pageLimit: 1024 ** 3, state, dispatch, setAnnouncement: () => {}, setNeedsUnlock: () => {}, getFileBytes: () => sourceBytes });
    return null;
  }

  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    container = document.createElement('div');
    vi.mocked(applyPageEdits).mockClear();
    vi.mocked(sendHandoff).mockClear();
  });

  function openPdf() {
    document.body.appendChild(container);
    act(() => render(<Probe />, container));
    act(() => dispatchAction({
      type: 'FILE_INITIALIZED',
      file: new File(['%PDF-source'], 'secret.pdf', { type: 'application/pdf' }),
      restored: false,
      elements: [box],
      past: [],
      carried: undefined,
      brush: { mode: 'box', size: 12 },
      activeColor: '#ffffff',
      activeBlurStrength: 0.3,
    }));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot render a page; applyPageEdits itself is tested on real pdf.js
    vi.mocked(applyPageEdits).mockImplementation(async () => ({ blob: new Blob(['%PDF-redacted'], { type: 'application/pdf' }) }));
  }

  it.each(['compress', 'sign'] as const)('hands %s the redacted PDF, never the source, on its own page', async (tool) => {
    openPdf();
    await act(async () => { await api.requestHandoff(tool); });
    expect(sendHandoff).toHaveBeenCalledTimes(1);
    const [target, payload, options] = vi.mocked(sendHandoff).mock.calls[0]!;
    expect(target).toBe(tool);
    const sent = payload as { fileName: string; fileType: string; fileBytes: ArrayBuffer };
    expect(sent.fileName).toBe('redacted_secret.pdf');
    expect(sent.fileType).toBe('application/pdf');
    expect(new TextDecoder().decode(sent.fileBytes)).toBe('%PDF-redacted');
    expect(options?.href).toBeUndefined();
  });

  it('never hands a PDF to Image to PDF, which takes pictures only', async () => {
    openPdf();
    await act(async () => { await api.requestHandoff('image-to-pdf'); });
    expect(sendHandoff).not.toHaveBeenCalled();
    expect(applyPageEdits, 'refused before any export is made').not.toHaveBeenCalled();
  });

  it('reports a saved file that cannot be read back, with its size, and still shows the hand-off failed (PDK-168)', async () => {
    openPdf();
    const blob = new Blob(['%PDF-redacted'], { type: 'application/pdf' });
    blob.arrayBuffer = () => Promise.reject(new Error('read-back failed'));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot render a page, and a Blob that cannot be read back cannot be provoked for real
    vi.mocked(applyPageEdits).mockImplementation(async () => ({ blob }));
    vi.spyOn(console, 'error');
    vi.mocked(reportError).mockClear();
    await act(async () => { await api.requestHandoff('compress'); });
    expect(sendHandoff).not.toHaveBeenCalled();
    const handoffReports = vi.mocked(reportError).mock.calls.filter(([, , step]) => step === 'read_handoff_bytes');
    expect(handoffReports).toHaveLength(1);
    const reported = handoffReports[0]![1];
    expect((reported as Error).name).toBe('RedactReadSavedCopyFailed');
    expect(diagnosisOf(reported)?.facts).toMatchObject({ bytes: 'under_1mb' });
    expect(handoffFailed).toBe(true);
  });
});

describe('useRedactExport offers pictures when pdf-lib cannot parse the PDF', () => {
  let container = document.createElement('div');
  let api: ReturnType<typeof useRedactExport>;
  let dispatchAction: (action: RedactAction) => void = () => {};
  let currentState: ReturnType<typeof initialRedactStateFromPreferences>;
  // pdf.js opens it, pdf-lib does not parse it: the real PdfParseFailed.
  let sourceBytes: ArrayBuffer;
  let getBytes: () => ArrayBuffer;
  // Neither pdf-lib nor pdf.js can read it: the picture export fails on it too.
  const garbageBytes = new TextEncoder().encode('%PDF-garbage').buffer as ArrayBuffer;
  beforeAll(async () => {
    pointAtLegacyWorker(pdfjs);
    const good = await buildPdf([{ lines: ['hello'] }], { useObjectStreams: false });
    sourceBytes = pdfLibCannotParse(good).buffer as ArrayBuffer;
  });
  const deleteElement = { id: 'd1', type: 'delete' as const, pageIndex: 0, left: 10, top: 10, width: 20, height: 20 };

  function Probe() {
    const [state, dispatch] = useReducer(redactReducer, undefined, initialRedactStateFromPreferences);
    dispatchAction = dispatch;
    currentState = state;
    api = useRedactExport({ pageLimit: 1024 ** 3, state, dispatch, setAnnouncement: () => {}, setNeedsUnlock: () => {}, getFileBytes: () => getBytes() });
    return <RedactPicturesDialog open={state.save.at === 'pictures'} onConfirm={api.acceptPictures} onCancel={api.declinePictures} />;
  }

  let clicks: string[];
  const onClick = (event: Event) => { const a = event.target as HTMLAnchorElement; if (a.download) clicks.push(a.download); };

  function openPdf(elements: unknown[] = [box]) {
    document.body.appendChild(container);
    act(() => render(<Probe />, container));
    act(() => dispatchAction({
      type: 'FILE_INITIALIZED',
      file: new File(['%PDF-source'], 'secret.pdf', { type: 'application/pdf' }),
      restored: false,
      elements: elements as never,
      past: [],
      carried: undefined,
      brush: { mode: 'box', size: 12 },
      activeColor: '#ffffff',
      activeBlurStrength: 0.3,
    }));
  }

  // The real export awaits its lazy chunks, so the outcome lands a few ticks after the click.
  const until = (condition: () => unknown) => vi.waitFor(() => expect(condition()).toBeTruthy(), { timeout: 5000 });
  const offered = () => until(() => currentState.save.at === 'pictures');
  const failed = () => until(() => currentState.save.at === 'failed');

  const buttons = () => Array.from(container.querySelectorAll('dialog button')).map((b) => b.textContent?.trim());
  const press = (label: string) => act(() => { (Array.from(container.querySelectorAll('dialog button')).find((b) => b.textContent?.trim() === label) as HTMLElement).click(); });

  beforeEach(() => {
    clicks = [];
    getBytes = () => sourceBytes;
    // Back to the real applyPageEdits: the describe above leaves its stand-in set.
    vi.mocked(applyPageEdits).mockReset();
    document.addEventListener('click', onClick, { capture: true });
    // Observing only: the real object URLs, as toolHarness does.
    vi.spyOn(URL, 'createObjectURL');
    vi.spyOn(URL, 'revokeObjectURL');
  });
  afterEach(() => {
    document.removeEventListener('click', onClick, { capture: true });
    act(() => render(null, container));
    container.remove();
    container = document.createElement('div');
    vi.mocked(buildRedactedFile).mockReset();
    vi.restoreAllMocks();
  });

  it('opens the dialog with the approved words and shows no export error', async () => {
    openPdf();
    await act(async () => { api.handleDownloadPdf(); });
    await offered();
    expect(container.querySelector('dialog')?.textContent).toContain("This PDF can't be saved with its text");
    expect(container.querySelector('dialog')?.textContent).toContain("We can save your redacted pages as pictures instead. What you covered is gone for good, but the text can't be selected or searched.");
    expect(buttons()).toContain('Save as pictures');
    expect(currentState.save).toEqual({ at: 'pictures', action: 'download' });
  });

  it('Save as pictures builds again with pictures: true and downloads the file', async () => {
    openPdf();
    await act(async () => { api.handleDownloadPdf(); });
    await offered();
    await act(async () => { press('Save as pictures'); });
    await until(() => clicks.length);
    expect(vi.mocked(buildRedactedFile).mock.calls[1]![0]).toMatchObject({ pictures: true });
    expect(clicks).toEqual(['redacted_secret.pdf']);
    expect(currentState.save.at).toBe('saved');
    expect(container.querySelector('dialog')?.hasAttribute('open') ?? false).toBe(false);
  });

  it('Cancel closes the dialog and delivers nothing', async () => {
    openPdf();
    await act(async () => { api.handleDownloadPdf(); });
    await offered();
    await act(async () => { press('Cancel'); });
    expect(currentState.save).toEqual({ at: 'idle' });
    expect(buildRedactedFile).toHaveBeenCalledTimes(1);
    expect(clicks).toEqual([]);
  });

  it('a failure while exporting pictures is today\'s failure, not a second offer', async () => {
    openPdf();
    await act(async () => { api.handleDownloadPdf(); });
    await offered();
    // The picture export fails for real on this file too (pdf.js cannot open it either): that is the second failure.
    getBytes = () => garbageBytes;
    await act(async () => { press('Save as pictures'); });
    await failed();
    expect(buildRedactedFile).toHaveBeenCalledTimes(2);
    expect(currentState.save).toEqual({ at: 'failed', detail: t.exportFailed });
  });

  it('a run with a delete element keeps today\'s failure', async () => {
    openPdf([box, deleteElement]);
    await act(async () => { api.handleDownloadPdf(); });
    await failed();
    expect(currentState.save).toEqual({ at: 'failed', detail: t.exportFailed });
  });

  it('any other error keeps today\'s failure', async () => {
    // No bytes at all: pdf-lib fails with MissingPDFHeaderError, not a PdfParseFailed.
    getBytes = () => new ArrayBuffer(0);
    openPdf();
    vi.mocked(reportUnfinishedSave).mockClear();
    await act(async () => { api.handleDownloadPdf(); });
    await failed();
    // PDK-249: beside its error, where the time went.
    expect(vi.mocked(reportUnfinishedSave).mock.calls.map(([, how]) => how)).toEqual(['failed']);
    expect(currentState.save).toEqual({ at: 'failed', detail: t.exportFailed });
  });

  it('tells a slow save\'s report that a brushed blur is a blur, not only a boxed one', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: only what the trace is told matters here, so the build ends at once.
    vi.mocked(buildRedactedFile).mockRejectedValueOnce(new Error('stop'));
    vi.mocked(exportTrace).mockClear();
    openPdf([{ id: 's1', type: 'blurStroke', pageIndex: 0, left: 10, top: 10, width: 20, height: 20, points: [[10, 10], [30, 30]], sizePt: 12 }]);
    await act(async () => { api.handleDownloadPdf(); });
    await failed();
    expect(vi.mocked(exportTrace).mock.calls[0]![0]).toMatchObject({ blurs: 1, solids: 0 });
  });

  it('a save that runs out of memory says so, with the file size (PDK-163)', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a real shortage of memory cannot be provoked in jsdom.
    vi.mocked(buildRedactedFile).mockRejectedValueOnce(new RangeError('Array buffer allocation failed'));
    openPdf();
    await act(async () => { api.handleDownloadPdf(); });
    await failed();
    expect(currentState.save).toEqual({ at: 'failed', detail: expect.stringMatching(/ran out of memory\. Your file is \d/) });
  });

  it('a hand-off keeps today\'s failure', async () => {
    openPdf();
    await act(async () => { await api.requestHandoff('compress'); });
    await failed();
    expect(currentState.save).toEqual({ at: 'failed', detail: t.exportFailed });
  });

  it('a file already known to be pictures-only builds with pictures: true on the first try, with no offer', async () => {
    openPdf();
    act(() => dispatchAction({ type: 'PICTURES_ONLY_DETECTED' }));
    await act(async () => { api.handleDownloadPdf(); });
    await until(() => clicks.length);
    expect(buildRedactedFile).toHaveBeenCalledTimes(1);
    expect(vi.mocked(buildRedactedFile).mock.calls[0]![0]).toMatchObject({ pictures: true });
    expect(clicks).toEqual(['redacted_secret.pdf']);
    expect(currentState.save.at).toBe('saved');
  });

  it('a pictures-only file with a delete element never builds pictures, which cannot apply a deletion', async () => {
    openPdf([box, deleteElement]);
    act(() => dispatchAction({ type: 'PICTURES_ONLY_DETECTED' }));
    await act(async () => { api.handleDownloadPdf(); });
    await failed();
    expect(buildRedactedFile).toHaveBeenCalledTimes(1);
    expect(vi.mocked(buildRedactedFile).mock.calls[0]![0].pictures).toBeFalsy();
    expect(currentState.save).toEqual({ at: 'failed', detail: t.exportFailed });
    expect(clicks).toEqual([]);
  });

  it('a hand-off of a pictures-only file also builds pictures', async () => {
    openPdf();
    act(() => dispatchAction({ type: 'PICTURES_ONLY_DETECTED' }));
    await act(async () => { await api.requestHandoff('compress'); });
    expect(vi.mocked(buildRedactedFile).mock.calls[0]![0]).toMatchObject({ pictures: true });
    expect(currentState.save.at).toBe('saved');
  });
});

describe('useRedactExport progress (PDK-171)', () => {
  let container = document.createElement('div');
  let api: ReturnType<typeof useRedactExport>;
  let dispatchAction: (action: RedactAction) => void = () => {};
  const seen: RedactAction[] = [];

  function Probe() {
    const [state, rawDispatch] = useReducer(redactReducer, undefined, initialRedactStateFromPreferences);
    const dispatch = (action: RedactAction) => { seen.push(action); rawDispatch(action); };
    dispatchAction = dispatch;
    api = useRedactExport({ pageLimit: 1024 ** 3, state, dispatch, setAnnouncement: () => {}, setNeedsUnlock: () => {}, getFileBytes: () => new TextEncoder().encode('%PDF-source').buffer });
    return null;
  }

  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    container = document.createElement('div');
    vi.mocked(buildRedactedFile).mockReset();
    seen.length = 0;
  });

  it('a 300-page export dispatches no progress action: the ticker lives outside the reducer', async () => {
    document.body.appendChild(container);
    act(() => render(<Probe />, container));
    act(() => dispatchAction({
      type: 'FILE_INITIALIZED', file: new File(['%PDF-source'], 'big.pdf', { type: 'application/pdf' }), restored: false,
      elements: [box], past: [], carried: undefined, brush: { mode: 'box', size: 12 }, activeColor: '#ffffff', activeBlurStrength: 0.3,
    }));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the per-page progress calls need 300 real pages; the real build runs in buildRedactedFile.test.ts
    vi.mocked(buildRedactedFile).mockImplementation(async ({ onProgress }) => {
      for (let i = 1; i <= 300; i++) onProgress(i / 300);
      return new Blob(['%PDF-redacted'], { type: 'application/pdf' });
    });
    // PDK-179: the check that follows reports on the same ticker, per page too.
    api.checkGate.check = async (_blob, onProgress, onPart) => {
      onPart?.('check_saved', 5);
      for (let i = 1; i <= 300; i++) onProgress(i / 300);
      return 'clean';
    };
    seen.length = 0;
    vi.mocked(reportSave).mockClear();
    await act(async () => { await api.handleSavePdf('share'); });
    expect(seen.filter((a) => (a.type as string) === 'EXPORT_PROGRESS')).toEqual([]);
    // Start, saved, check started, delivered (and the colours read, when the build reports them): never one per page.
    expect(seen.length).toBeLessThan(8);
    expect(api.progress.get().fraction).toBe(1);
    // PDK-249: the check's own parts reach the slow-save report.
    expect(vi.mocked(reportSlowSave).mock.lastCall?.[0].ms).toMatchObject({ check_saved: 5 });
    // And every save, slow or not, is counted once with what there was to hide.
    expect(vi.mocked(reportSave).mock.calls).toMatchObject([[{ boxes: 1, marked: 1 }, expect.any(Number)]]);
  });
});
