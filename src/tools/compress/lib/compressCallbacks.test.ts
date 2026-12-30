// @vitest-environment jsdom
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { useRef } from 'preact/hooks';
import { useComparePreviews } from '../hooks/useComparePreviews.ts';
import { englishCompressMessages as t } from '../messages';
import { ANALYSIS_SHAPES, buildAnalysisPdf, type AnalysisShape } from '../../../test/support/analysisPdfFixtures.ts';
import { HeldFile } from '../../../test/support/heldFile.ts';
import { useCompressMachine } from '../state/useCompressMachine.ts';
import { compressImageToTarget } from './compressImage.js';
import { compressPdf, compressPdfToTarget } from './compress.js';
import { compressPdfImages, compressPdfImagesToTarget } from './compressImages.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { CHUNK_FAILURE_EVENT } from '#lib/app/chunkFailureHandoff.ts';
import { createCompressCallbacks, superseded } from './compressCallbacks.ts';
import { PDFJS_IMPORT_LIMIT_MS, pdfjsWithinLimit, stuckPdfjsImport } from '#lib/pdf/pdfjsImportDeadline.ts';
import { PdfjsImportStuck, PdfOpenTimedOut } from '#lib/pdf/pdfErrors.ts';

vi.mock('./compressImage.js', { spy: true });
vi.mock('./compress.js', { spy: true });
vi.mock('./compressImages.js', { spy: true });
vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

// oxlint-disable-next-line landmines/no-test-doubles -- Forced: the real compressor decodes the photo with createImageBitmap or a blob: Image, which jsdom lacks.
vi.mocked(compressImageToTarget).mockImplementation((async (file: File) => ({
  blob: new Blob([new Uint8Array(10)], { type: 'image/jpeg' }),
  metTarget: true,
  width: 4,
  height: 3,
  originalWidth: 8,
  originalHeight: 6,
  file,
})) as never);

// The real compare previews hook, so a landed result reaches the real previews.
function realCompare() {
  const host = document.createElement('div');
  mounted.push(host);
  const ref: { current: ReturnType<typeof useComparePreviews> | null } = { current: null };
  const Probe = () => {
    ref.current = useComparePreviews({ runTokenRef: useRef(0) });
    return null;
  };
  act(() => render(h(Probe, null), host));
  return ref;
}

function setup(fileName = 'photo.png', { gateOpen = true, online = true, chunkFailureTarget }: { gateOpen?: boolean; online?: boolean; chunkFailureTarget?: EventTarget } = {}) {
  const onOffline = vi.fn();
  const onChunkReload = vi.fn();
  const file = new File([new Uint8Array(100)], fileName, { type: 'image/png' });
  const machine = realMachine();
  act(() => {
    machine.send({ type: 'fileAccepted' });
    if (gateOpen) machine.send({ type: 'gateOpened' });
  });
  const compare = realCompare();
  const setAnnouncement = vi.fn();
  const callbacks = createCompressCallbacks({
    t,
    machine,
    compare: compare.current!,
    currentFileRef: { current: file },
    optionsRef: { current: { level: 'medium', targetKB: 5, flatten: false } },
    setAnnouncement: setAnnouncement as never,
    offlineNotReady: 'offline line',
    outOfMemory: { file: 'no memory for {size}', files: '', memory: '', memoryUnknown: 'shared' },
    onOffline,
    isOnline: () => online,
    chunkFailureTarget,
    onChunkReload,
  });
  return { file, machine, compare, setAnnouncement, callbacks, onOffline, onChunkReload };
}

describe('superseded', () => {
  it('throws an abort so usePreparedOutput drops the run quietly', () => {
    expect(() => superseded()).toThrow();
    expect(() => superseded()).toThrow(expect.objectContaining({ name: 'AbortError' }));
  });
});

describe('createCompressCallbacks', () => {
  let createUrl: MockInstance<typeof URL.createObjectURL>;
  let revokeUrl: MockInstance<typeof URL.revokeObjectURL>;
  beforeEach(() => {
    // Spy-through: Node's real object URLs, only watched.
    createUrl = vi.spyOn(URL, 'createObjectURL');
    revokeUrl = vi.spyOn(URL, 'revokeObjectURL');
  });
  afterEach(() => {
    createUrl.mockRestore();
    revokeUrl.mockRestore();
  });

  it('build starts the machine and returns an image result with its meta', async () => {
    const { callbacks, machine } = setup();
    const progress = vi.fn();
    const built = await callbacks.build(new AbortController().signal, progress);
    expect(machine.read().runCount).toBe(1);
    expect(built.meta?.outputType).toBe('image/jpeg');
    expect(built.meta?.announcement).toBe(t.imageComplete);
    expect(built.meta?.dimensions).toEqual({ width: 4, height: 3, originalWidth: 8, originalHeight: 6 });
  });

  it('build is superseded while the gate is closed', async () => {
    const { callbacks, machine } = setup('photo.png', { gateOpen: false });
    expect(machine.read().runnable).toBe(false);
    await expect(callbacks.build(new AbortController().signal, vi.fn())).rejects.toThrow();
    expect(machine.read().runCount).toBe(0);
  });

  it('fail announces the image failure for an image file', () => {
    const { callbacks, setAnnouncement } = setup();
    callbacks.fail(new Error('boom'));
    expect(setAnnouncement).toHaveBeenCalledWith(t.imageFailed);
  });

  // PDK-168: the report carries the wrapped error; the person-facing handling keeps reading the raw one.
  it('fail reports the wrapped error it is handed, and facts name the file size and the level', () => {
    const { callbacks, setAnnouncement } = setup();
    vi.mocked(reportError).mockClear();
    const raw = new Error('boom');
    const wrapped = documentFailed('CompressPhoto', raw, { bytes: 9, pages: 'unknown', progress_pct: 40 });
    callbacks.fail(raw, wrapped);
    expect(reportError).toHaveBeenCalledWith('pdf_tool_run', wrapped, 'compress');
    expect(diagnosisOf(wrapped)?.facts).toMatchObject({ level: 'medium', stage: 'unknown', progress_pct: 40 });
    expect(setAnnouncement).toHaveBeenCalledWith(t.imageFailed);
    expect(callbacks.facts()).toEqual({ bytes: expect.any(Number), level: 'medium' });
  });

  it('fail reports the error itself when no wrapped one is handed', () => {
    const { callbacks } = setup();
    vi.mocked(reportError).mockClear();
    const raw = new Error('boom');
    callbacks.fail(raw);
    expect(reportError).toHaveBeenCalledWith('pdf_tool_run', expect.objectContaining({ name: 'CompressPhotoFailed', cause: raw }), 'compress');
  });

  it('fail names a shortage of memory with the file size, and reports it by name (PDK-163)', () => {
    const { callbacks, setAnnouncement } = setup();
    vi.mocked(reportError).mockClear();
    callbacks.fail(new RangeError('Array buffer allocation failed'));
    expect(setAnnouncement).toHaveBeenCalledExactlyOnceWith('no memory for 100 B shared');
    expect(reportError).toHaveBeenCalledWith('pdf_tool_run', expect.objectContaining({ name: 'CompressPhotoOutOfMemory' }), 'compress');
  });

  // MEM-44: the PDF engine chunk failing to load with no connection is not a bad file.
  it('fail says the offline line when the engine chunk could not be fetched offline', () => {
    const { callbacks, setAnnouncement } = setup('photo.png', { online: false });
    callbacks.fail(new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js'));
    expect(setAnnouncement).toHaveBeenCalledWith('offline line');
  });

  it('fail records the offline failure once, at the catch, for the card to read', () => {
    const { callbacks, onOffline } = setup('photo.png', { online: false });
    const err = new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js');
    callbacks.fail(err);
    expect(onOffline).toHaveBeenCalledExactlyOnceWith(err);
  });

  it('fail records nothing for the same error online', () => {
    const { callbacks, onOffline } = setup('photo.png', { online: true });
    callbacks.fail(new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js'));
    expect(onOffline).not.toHaveBeenCalled();
  });

  it('fail keeps the generic failure for the same error online', () => {
    const { callbacks, setAnnouncement } = setup('photo.png', { online: true });
    callbacks.fail(new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js'));
    expect(setAnnouncement).toHaveBeenCalledWith(t.imageFailed);
  });

  // PDK-134: a stale-build chunk failure online is handed to MEM-38's reload, not shown as a bad file.
  describe('a stale-build chunk failure', () => {
    const chunkError = () => new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js');
    const listening = (accept: boolean) => {
      const target = new EventTarget();
      const heard = { calls: 0 };
      target.addEventListener(CHUNK_FAILURE_EVENT, (e) => {
        heard.calls += 1;
        if (accept) e.preventDefault();
      }, { passive: false });
      return { target, heard };
    };

    it('online, a reload that takes it shows no error, reports nothing and goes back to the empty state', () => {
      const { target } = listening(true);
      const { callbacks, setAnnouncement, onChunkReload, onOffline } = setup('photo.png', { chunkFailureTarget: target });
      callbacks.fail(chunkError());
      expect(onChunkReload).toHaveBeenCalledTimes(1);
      expect(setAnnouncement).not.toHaveBeenCalled();
      expect(onOffline).not.toHaveBeenCalled();
      expect(reportError).not.toHaveBeenCalled();
    });

    it('online, a reload that declines leaves the error as it is today', () => {
      const { target, heard } = listening(false);
      const { callbacks, setAnnouncement, onChunkReload } = setup('photo.png', { chunkFailureTarget: target });
      callbacks.fail(chunkError());
      expect(heard.calls).toBe(1);
      expect(onChunkReload).not.toHaveBeenCalled();
      expect(setAnnouncement).toHaveBeenCalledWith(t.imageFailed);
      expect(reportError).toHaveBeenCalledTimes(1);
    });

    it('a damaged file online is an error and the reload is never asked', () => {
      const { target, heard } = listening(true);
      const { callbacks, setAnnouncement, onChunkReload } = setup('photo.png', { chunkFailureTarget: target });
      callbacks.fail(new Error('boom'));
      expect(heard.calls).toBe(0);
      expect(onChunkReload).not.toHaveBeenCalled();
      expect(setAnnouncement).toHaveBeenCalledWith(t.imageFailed);
    });

    it('offline keeps the offline line and the reload is never asked', () => {
      const { target, heard } = listening(true);
      const { callbacks, setAnnouncement, onChunkReload } = setup('photo.png', { online: false, chunkFailureTarget: target });
      callbacks.fail(chunkError());
      expect(heard.calls).toBe(0);
      expect(onChunkReload).not.toHaveBeenCalled();
      expect(setAnnouncement).toHaveBeenCalledWith('offline line');
    });
  });

  it('land tells the machine, announces, clears and opens the compare', async () => {
    const { callbacks, machine, compare, setAnnouncement, file } = setup();
    const built = await callbacks.build(new AbortController().signal, vi.fn());
    const blob = (built as { blob: Blob }).blob;
    // An earlier result is on screen and a Download tap is waiting for this one.
    await act(async () => compare.current!.open(file, new Blob(['old'], { type: 'image/jpeg' })));
    const previous = compare.current!.previews!.after;
    act(() => machine.send({ type: 'busyTapped' }));
    expect(machine.read().tapped).toBe(true);
    act(() => callbacks.land(built));
    expect(machine.read().tapped).toBe(false);
    expect(setAnnouncement).toHaveBeenCalledWith(t.imageComplete);
    expect(revokeUrl).toHaveBeenCalledWith(previous);
    expect(createUrl).toHaveBeenLastCalledWith(blob);
    expect(compare.current!.previews!.after).not.toBe(previous);
  });

  it('land skips the compare for a passthrough', () => {
    const { callbacks, compare, setAnnouncement } = setup();
    expect(createUrl).not.toHaveBeenCalled();
    act(() => callbacks.land({ blob: new Blob(), pageCount: 0, meta: { passthrough: true, announcement: 'x' } as never }));
    expect(setAnnouncement).toHaveBeenCalledWith('x');
    expect(createUrl).not.toHaveBeenCalled();
    expect(compare.current!.previews).toBeNull();
  });
});

const mounted: HTMLElement[] = [];
afterEach(() => {
  for (const host of mounted.splice(0)) act(() => render(null, host));
});

// The real machine hook, so a token bump reaches a build in flight.
function realMachine() {
  const host = document.createElement('div');
  mounted.push(host);
  const ref: { current: ReturnType<typeof useCompressMachine> | null } = { current: null };
  const Probe = () => {
    ref.current = useCompressMachine();
    return null;
  };
  act(() => render(h(Probe, null), host));
  return ref.current!;
}

type Shape = AnalysisShape | 'locked';

async function shapeBytes(shape: Shape): Promise<Uint8Array> {
  if (shape === 'locked') return new Uint8Array(await readFile(resolve(process.cwd(), 'src/lib/__fixtures__/encrypted/needs-password.pdf')));
  return buildAnalysisPdf(ANALYSIS_SHAPES[shape]);
}

async function pdfSetup(shape: Shape, name = 'doc.pdf') {
  const bytes = await shapeBytes(shape);
  const file = new HeldFile(bytes.slice(), name, { held: false });
  const machine = realMachine();
  act(() => {
    machine.send({ type: 'fileAccepted' });
    machine.send({ type: 'gateOpened' });
  });
  const compare = { clear: vi.fn(), open: vi.fn() };
  const setAnnouncement = vi.fn();
  const currentFileRef = { current: file };
  const optionsRef = { current: { level: 'medium', targetKB: 100, flatten: false } };
  const callbacks = createCompressCallbacks({
    t,
    machine,
    compare: compare as never,
    currentFileRef,
    optionsRef,
    setAnnouncement: setAnnouncement as never,
  });
  return { file, machine, compare, setAnnouncement, currentFileRef, optionsRef, callbacks };
}

const run = (callbacks: ReturnType<typeof createCompressCallbacks>, onProgress: (p: number) => void = () => {}) =>
  callbacks.build(new AbortController().signal, onProgress);

describe('createCompressCallbacks on real PDFs', () => {
  beforeEach(() => {
    for (const fn of [compressPdf, compressPdfToTarget, compressPdfImages, compressPdfImagesToTarget]) vi.mocked(fn).mockClear();
  });

  it('Balanced calls compressPdfImages with the medium level and never compressPdf', async () => {
    const { callbacks, file } = await pdfSetup('textOnly');
    await run(callbacks);
    expect(compressPdfImages).toHaveBeenCalledTimes(1);
    expect(compressPdfImages).toHaveBeenCalledWith(file, expect.objectContaining({ maxLongSidePx: 1600, quality: 0.6 }));
    expect(compressPdf).not.toHaveBeenCalled();
    expect(compressPdfToTarget).not.toHaveBeenCalled();
  });

  it('Exact size runs with the 100 KB default, a preset runs again, and the page-rendering engine is never touched', async () => {
    const { callbacks, file, optionsRef } = await pdfSetup('textOnly');
    optionsRef.current = { level: 'target', targetKB: 100, flatten: false };
    await run(callbacks);
    expect(compressPdfImagesToTarget).toHaveBeenCalledTimes(1);
    expect(compressPdfImagesToTarget).toHaveBeenLastCalledWith(file, expect.objectContaining({ targetKB: 100 }));
    optionsRef.current = { level: 'target', targetKB: 500, flatten: false };
    await run(callbacks);
    expect(compressPdfImagesToTarget).toHaveBeenCalledTimes(2);
    expect(compressPdfImagesToTarget).toHaveBeenLastCalledWith(file, expect.objectContaining({ targetKB: 500 }));
    expect(compressPdfImages).not.toHaveBeenCalled();
    expect(compressPdf).not.toHaveBeenCalled();
    expect(compressPdfToTarget).not.toHaveBeenCalled();
  });

  it('ticking the switch calls compressPdf and not compressPdfImages again', async () => {
    const { callbacks, file, optionsRef } = await pdfSetup('textOnly');
    await run(callbacks);
    expect(compressPdfImages).toHaveBeenCalledTimes(1);
    optionsRef.current = { level: 'medium', targetKB: 100, flatten: true };
    file.hold();
    void run(callbacks);
    await file.started;
    expect(compressPdf).toHaveBeenCalledTimes(1);
    expect(vi.mocked(compressPdf).mock.calls[0][0]).toBe(file);
    expect(vi.mocked(compressPdf).mock.calls[0][1]).toEqual(expect.objectContaining({ level: 'medium' }));
    expect(compressPdfImages).toHaveBeenCalledTimes(1);
  });

  // After the protection check's wait on pdf.js ran out, a build that needs pdf.js fails at once rather than waiting
  // a second limit on the same download; one that does not need it carries on. The stuck state is the real one: a held
  // import whose limit runs out on a faked clock, let through at the end of each test.
  describe('while pdf.js\'s import is stuck', () => {
    let arrive: () => void = () => {};
    async function stickPdfjs() {
      vi.useFakeTimers();
      try {
        const timedOut = pdfjsWithinLimit(new Promise((resolve) => { arrive = () => resolve({}); }), { purpose: 'encryption_check', bytes: 10 })
          .then(() => null, (error: unknown) => error);
        await vi.advanceTimersByTimeAsync(PDFJS_IMPORT_LIMIT_MS);
        const stuck = await timedOut;
        expect(stuckPdfjsImport()).toBe(stuck);
        return stuck as PdfOpenTimedOut;
      } finally {
        vi.useRealTimers();
      }
    }
    afterEach(async () => {
      arrive();
      await Promise.resolve();
    });

    it.each([['a level', 'medium'], ['Exact size', 'target']])('a flattened build at %s fails at once, its own error with that timeout as the cause, and renders nothing', async (_name, level) => {
      const { callbacks, optionsRef } = await pdfSetup('textOnly');
      optionsRef.current = { level, targetKB: 1, flatten: true };
      const stuck = await stickPdfjs();
      // Its own error, not the probe's: the timeout was reported where it ran out, with the probe's stack and facts.
      const error = await run(callbacks).then(() => null, (thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(PdfjsImportStuck);
      expect((error as PdfjsImportStuck).cause).toBe(stuck);
      expect((error as PdfjsImportStuck).facts).toMatchObject({ purpose: 'compress_flatten', level });
      expect(compressPdf).not.toHaveBeenCalled();
      expect(compressPdfToTarget).not.toHaveBeenCalled();
    });

    it('the default build does not need pdf.js and carries on', async () => {
      const { callbacks } = await pdfSetup('textOnly');
      await stickPdfjs();
      await expect(run(callbacks)).resolves.toEqual(expect.objectContaining({ blob: expect.any(Blob) }));
      expect(compressPdfImages).toHaveBeenCalledTimes(1);
    });
  });

  it('raises one buildStarted per started build', async () => {
    const { callbacks, machine } = await pdfSetup('textOnly');
    await run(callbacks);
    expect(machine.read().runCount).toBe(1);
    await run(callbacks);
    expect(machine.read().runCount).toBe(2);
  });

  it('a stale run reporting progress after a level change does not move the shown percentage', async () => {
    const { callbacks, machine } = await pdfSetup('textOnly');
    const shown: number[] = [];
    await run(callbacks, (p) => shown.push(p));
    const staleProgress = vi.mocked(compressPdfImages).mock.calls[0][1].onProgress as (p: number) => void;
    staleProgress(0.4);
    expect(shown).toEqual([0.4]);
    machine.send({ type: 'optionChanged' });
    staleProgress(0.8);
    expect(shown).toEqual([0.4]);
  });

  it('a level change during a run drops that run\'s result, and only the latest level builds after it', async () => {
    const { callbacks, machine, optionsRef } = await pdfSetup('textOnly');
    // The token is read before the build's first await, so a change sent right after the call lands in flight.
    const first = run(callbacks);
    machine.send({ type: 'optionChanged' });
    optionsRef.current = { level: 'low', targetKB: 100, flatten: false };
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    const latest = await run(callbacks);
    expect(latest.meta?.passthrough).toBe(true);
    expect(compressPdfImages).toHaveBeenCalledTimes(2);
    expect(vi.mocked(compressPdfImages).mock.calls[1][1]).toEqual(expect.objectContaining({ maxLongSidePx: 2400, quality: 0.8 }));
  });

  it('does not land a stale compress result when the file is replaced mid-run', async () => {
    const { callbacks, machine, currentFileRef, setAnnouncement } = await pdfSetup('textOnly', 'run_a.pdf');
    const first = run(callbacks);
    const replacement = new HeldFile((await buildAnalysisPdf(ANALYSIS_SHAPES.single)).slice(), 'run_b.pdf', { held: false });
    currentFileRef.current = replacement;
    act(() => {
      machine.send({ type: 'fileAccepted' });
      machine.send({ type: 'gateOpened' });
    });
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    const second = await run(callbacks);
    expect(vi.mocked(compressPdfImages).mock.calls[1][0]).toBe(replacement);
    expect(second.meta?.filename).toBe('run_b-compressed.pdf');
    expect(setAnnouncement).not.toHaveBeenCalled();
  });

  it('a build aborted by its signal lands nothing', async () => {
    const { callbacks } = await pdfSetup('textOnly');
    const controller = new AbortController();
    const pending = callbacks.build(controller.signal, () => {});
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  describe.each([
    ['no-images', 'textOnly', t.imagesNoImagesNotice],
    ['encrypted', 'locked', t.lockedTitle],
    ['unsupported', 'pictures', t.unsupportedTitle],
  ] as const)('reason %s', (reason, shape, announced) => {
    it('hands the input back unchanged with the reason, and the live region hears the announcement', async () => {
      const { callbacks, file, setAnnouncement } = await pdfSetup(shape);
      const built = await run(callbacks);
      expect(built.meta?.imageReason).toBe(reason);
      expect('blob' in built && built.blob).toBe(file);
      expect(built.meta?.passthrough).toBe(true);
      expect(built.meta?.unchanged).toBe(true);
      callbacks.land(built);
      expect(setAnnouncement).toHaveBeenCalledWith(announced);
    });
  });
});
