import type { MutableRef, Dispatch, StateUpdater } from 'preact/hooks';
import type { Built } from '#lib/output/usePreparedOutput.ts';
import { throwIfAborted } from '#lib/output/abort.js';
import { deriveFileKind } from '#lib/handoff/fileKind.js';
import { handOffChunkFailure } from '#lib/app/chunkFailureHandoff.ts';
import { isOfflineEngineFailure } from '#lib/pdf/offlineEngineFailure.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed, known } from '#lib/telemetry/failed.ts';
import type { Reportable } from '#lib/telemetry/diagnosedError.ts';
import { isOutOfMemory, outOfMemoryLine, type OutOfMemoryWords } from '#lib/telemetry/outOfMemory.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { compressPdf, compressPdfToTarget } from './compress.js';
import { stuckPdfjsImport } from '#lib/pdf/pdfjsImportDeadline.ts';
import { PdfjsImportStuck } from '#lib/pdf/pdfErrors.ts';
import { compressImageToTarget, photoTooLargeToDraw } from './compressImage.js';
import { compressedFileName as deriveDownloadName } from './outputName.ts';
import { flattenMeta } from './flattenMeta.ts';
import { isCurrentRun } from '../state/compressMachine.ts';
import type { useCompressMachine } from '../state/useCompressMachine.ts';
import type { CompressMessages } from '../messages';
import { imageRunAnnouncement, photoTooLargeText } from './resultView.ts';
import type { useComparePreviews } from '../hooks/useComparePreviews.ts';

/** What a finished build hands the island beside its blob, so a cached one lands exactly as a fresh one. */
export interface CompressMeta {
  filename: string;
  outputType: string;
  metTarget: boolean;
  passthrough: boolean;
  unchanged: boolean;
  rasterBytes: number | null;
  imageReason: string | null;
  keptBytes: number;
  resultImageBytes: number;
  dimensions: { width: number; height: number; originalWidth: number; originalHeight: number } | null;
  announcement: string;
}

/** What a failed build's report is called. */
export const buildJob = (file: File | null, flatten: boolean): string => {
  if (file && deriveFileKind(file) === 'image') return 'CompressPhoto';
  return flatten ? 'CompressFlatten' : 'CompressPictures';
};

/** The build is superseded: usePreparedOutput drops an AbortError without reporting it. */
export const superseded = (): never => {
  throwIfAborted(AbortSignal.abort());
  throw new Error('unreachable');
};

/** Where a build had got to, written by the compress functions for the report of its failure. */
interface Trace { stage?: string; page?: number; pages?: number; picture?: number; pictures?: number }

interface BuildStep {
  trace: Trace;
  activeFile: File;
  targetKB: number;
  level: string;
  onProgress: (fraction: number) => void;
  isCurrent: () => boolean;
  t: CompressMessages;
}

async function buildImage({ activeFile, targetKB, onProgress, isCurrent, t }: BuildStep): Promise<Built<CompressMeta>> {
  const result = await compressImageToTarget(activeFile, { targetKB, onProgress });
  if (!isCurrent()) throw superseded();
  const resultType = result.blob.type || 'image/jpeg';
  return {
    blob: result.blob,
    pageCount: 0,
    meta: {
      filename: deriveDownloadName(activeFile.name, resultType),
      outputType: resultType,
      metTarget: result.metTarget,
      // compressImageToTarget's passthrough rule returns the input File itself as `blob` when it was
      // already under target - reference equality is exactly that check.
      passthrough: result.blob === activeFile,
      unchanged: false,
      rasterBytes: null,
      imageReason: null,
      keptBytes: 0,
      resultImageBytes: 0,
      dimensions: { width: result.width, height: result.height, originalWidth: result.originalWidth, originalHeight: result.originalHeight },
      announcement: result.metTarget ? t.imageComplete : t.missedTarget,
    },
  };
}

async function buildPdfImages({ activeFile, targetKB, level, onProgress, isCurrent, t, trace }: BuildStep): Promise<Built<CompressMeta>> {
  const { compressPdfImages, compressPdfImagesToTarget, IMAGE_LEVELS } = await import('./compressImages.js');
  const result: { blob: Blob; metTarget?: boolean; reason: string; keptBytes?: number; imageBytes?: number } = level === 'target'
    ? await compressPdfImagesToTarget(activeFile, { targetKB, onProgress, trace })
    : await compressPdfImages(activeFile, { ...IMAGE_LEVELS[level as 'high' | 'medium' | 'low'], onProgress, trace });
  if (!isCurrent()) throw superseded();
  const imageBlob = result.blob;
  const resultType = imageBlob.type || 'application/pdf';
  const isPassthrough = imageBlob === activeFile;
  const isUnchanged = isPassthrough && result.reason !== 'under-target';
  return {
    blob: imageBlob,
    pageCount: 0,
    meta: {
      filename: deriveDownloadName(activeFile.name, resultType),
      outputType: resultType,
      metTarget: result.metTarget ?? true,
      passthrough: isPassthrough,
      unchanged: isUnchanged,
      rasterBytes: null,
      imageReason: result.reason,
      keptBytes: result.keptBytes ?? 0,
      resultImageBytes: result.imageBytes ?? 0,
      dimensions: null,
      announcement: imageRunAnnouncement(result.reason, isUnchanged, t),
    },
  };
}

async function buildPdfFlattened({ activeFile, targetKB, level, onProgress, isCurrent, t, trace }: BuildStep): Promise<Built<CompressMeta>> {
  // Flattening renders with pdf.js. When the protection check's wait on pdf.js already ran out and the download is
  // still stuck, fail now with that timeout rather than wait a second limit on it. The default build needs no pdf.js.
  const stuck = stuckPdfjsImport();
  if (stuck) throw new PdfjsImportStuck(stuck, { purpose: 'compress_flatten', level });
  let compressedBlob: Blob;
  let didMeetTarget = true;
  let resultRasterBytes: number | null = null;
  if (level === 'target') {
    const result = await compressPdfToTarget(activeFile, { targetKB, onProgress, trace });
    compressedBlob = result.blob;
    didMeetTarget = result.metTarget;
    resultRasterBytes = result.rasterBytes;
  } else {
    const result = await compressPdf(activeFile, { level, onProgress, trace });
    compressedBlob = result.blob;
    resultRasterBytes = result.rasterBytes;
  }
  if (!isCurrent()) throw superseded();
  return {
    blob: compressedBlob,
    pageCount: 0,
    meta: flattenMeta({ activeFile, blob: compressedBlob, level, metTarget: didMeetTarget, rasterBytes: resultRasterBytes, t }),
  };
}

interface CompressCallbacksInput {
  t: CompressMessages;
  machine: ReturnType<typeof useCompressMachine>;
  compare: ReturnType<typeof useComparePreviews>;
  currentFileRef: MutableRef<File | null>;
  optionsRef: MutableRef<{ level: string; targetKB: number; flatten: boolean }>;
  setAnnouncement: Dispatch<StateUpdater<string>>;
  /** MEM-44: the line a failed PDF-engine fetch shows offline, and how the browser's connection is read (a test supplies it). */
  offlineNotReady?: string;
  /** PDK-163: the shell's line for a build that ran out of memory. */
  outOfMemory?: OutOfMemoryWords;
  /** Told the failure the moment it is judged offline, so the card reads that verdict instead of deciding again at render. */
  onOffline?: (err: unknown) => void;
  isOnline?: () => boolean;
  /** PDK-134: where a stale-build chunk failure is announced (a test supplies one; undefined is window). */
  chunkFailureTarget?: EventTarget;
  /** PDK-134: the page is reloading onto the current build, so the tool goes back to its empty state. */
  onChunkReload?: () => void;
}

export interface CompressCallbacks {
  build: (signal: AbortSignal, onProgress: (fraction: number) => void) => Promise<Built<CompressMeta>>;
  fail: (err: unknown, reportable?: Reportable) => void;
  /** What a failed build tells the report about its input (PDK-168): the active file's size and the chosen level. */
  facts: () => { bytes: number; level: string };
  land: (built: Built<CompressMeta>) => void;
}

/** The build, failure and landing callbacks usePreparedOutput is handed; the island assigns them each render. */
export function createCompressCallbacks({ t, machine, compare, currentFileRef, optionsRef, setAnnouncement, offlineNotReady, outOfMemory, onOffline, isOnline = () => navigator.onLine, chunkFailureTarget, onChunkReload }: CompressCallbacksInput): CompressCallbacks {
  const traces = new WeakMap<object, Trace>();

  // One build: reads the options and the file through refs (the render that carries them may not have
  // happened yet), and touches no state but the run counter. It returns what to land.
  const build = async (signal: AbortSignal, reportProgress: (fraction: number) => void): Promise<Built<CompressMeta>> => {
    const activeFile = currentFileRef.current;
    if (!machine.read().runnable || !activeFile) throw superseded();
    const { level, targetKB, flatten } = optionsRef.current;
    // Read before the first await: a drop or Replace pick, or an option change, swaps the token under a
    // run in flight, and then it lands nothing and moves no ring.
    const runToken = machine.read().runToken;
    const isCurrent = () => isCurrentRun(machine.read(), runToken) && !signal.aborted;
    const onProgress = (p: number) => {
      if (isCurrent()) reportProgress(p);
    };
    const isImage = deriveFileKind(activeFile) === 'image';
    recordAction('export');
    machine.send({ type: 'buildStarted' });

    const trace: Trace = {};
    const step: BuildStep = { activeFile, targetKB, level, onProgress, isCurrent, t, trace };
    try {
      if (isImage) return await buildImage(step);
      return await (flatten ? buildPdfFlattened(step) : buildPdfImages(step));
    } catch (err) {
      if (err && typeof err === 'object') traces.set(err, trace);
      throw err;
    }
  };

  const facts = () => ({ bytes: currentFileRef.current?.size ?? 0, level: optionsRef.current.level });

  const fail = (err: unknown, reportable?: Reportable) => {
    // PDK-134: a stale build's missing chunk, online: the page is reloading, so no error and no report.
    if (handOffChunkFailure(err, { online: isOnline(), target: chunkFailureTarget, onlyThisFileOpen: true })) {
      onChunkReload?.();
      return;
    }
    // MEM-44: the engine could not be fetched with no connection: not a bug and not a bad file, so nothing is reported.
    if (offlineNotReady && isOfflineEngineFailure(err, isOnline())) {
      onOffline?.(err);
      setAnnouncement(offlineNotReady);
      return;
    }
    const file = currentFileRef.current;
    const { stage, page, pages, picture, pictures } = (err && typeof err === 'object' ? traces.get(err) : undefined) ?? {};
    // `reportable` is already named after the build's job; this adds where it had got to.
    reportError('pdf_tool_run', documentFailed(buildJob(file, optionsRef.current.flatten), reportable ?? err, {
      bytes: file?.size ?? 'unknown', pages: known(pages), level: optionsRef.current.level,
      stage: stage ?? 'unknown',
      ...(page ? { page } : {}), ...(pictures ? { pictures } : {}), ...(picture === undefined ? {} : { picture_index: picture }),
    }), 'compress');
    const undrawn = photoTooLargeToDraw(err);
    if (outOfMemory && isOutOfMemory(err)) setAnnouncement(outOfMemoryLine(outOfMemory, file?.size ?? 0));
    else if (undrawn) setAnnouncement(Object.values(photoTooLargeText(undrawn, t)).join(' '));
    else setAnnouncement(currentFileRef.current && deriveFileKind(currentFileRef.current) === 'image' ? t.imageFailed : t.failed);
  };

  // A build landed, fresh or from the cache (usePreparedOutput drops one for any other key).
  const land = (built: Built<CompressMeta>) => {
    if (!built.meta || !('blob' in built)) return;
    machine.send({ type: 'buildLanded' });
    setAnnouncement(built.meta.announcement);
    compare.clear();
    // Open by default (SEO-25, 2026-09-12). Not for a passthrough, whose slider would hold the same bytes on both sides.
    if (!built.meta.passthrough) compare.open(currentFileRef.current, built.blob).catch((err) => reportError('pdf_render',
      documentFailed('CompressPreview', err, { bytes: built.blob.size, pages: 'unknown' }), 'compare_open'));
  };
  return { build, fail, facts, land };
}
