import { useCallback } from 'preact/hooks';
import type { MutableRef } from 'preact/hooks';
import { throwIfAborted } from '#lib/output/abort.js';
import type { QuietPolicy } from '#lib/output/quietPrepare.ts';
import { usePreparedOutput } from '#lib/output/usePreparedOutput.ts';
import { buildFailureReport } from '#lib/output/buildFailureReport.ts';
import { useSaveToDrive } from '#shell/pageWorkspace/useSaveToDrive.ts';
import { useDownloadFlow } from '#shell/pageWorkspace/useDownloadFlow.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { loadPipeline } from '../lib/loadPipeline.ts';
import { exportKeyFor } from '../lib/scanPages.ts';
import { SIZE_LIMITS, type SizeLimitId } from '../lib/scanBudget.ts';
import type { BuiltPage, PageSize, ProcessedPage } from '../lib/scanPipeline.ts';
import type { ScanPage, ScanWork } from '../state/scanWork.ts';
import { englishScanMessages as t } from '../messages.ts';

interface ScanExportInput {
  pages: ScanPage[];
  failedIds: number[];
  pageSize: PageSize;
  limit: SizeLimitId;
  customName: string | null;
  /** The date-based name used when the person has not typed one. */
  defaultName: string;
  work: ScanWork;
  processed: (page: ScanPage) => Promise<ProcessedPage>;
  unmountedRef: MutableRef<boolean>;
  bumpBuilt: () => void;
  setAnnouncement: (text: string) => void;
  quietPolicy: QuietPolicy | undefined;
  navigate: ((href: string) => void) | undefined;
}

/** One build of the PDF from the latest render's inputs (work.inputs), pages made one at a time. */
async function buildScan(input: ScanExportInput, signal: AbortSignal, onProgress: (fraction: number) => void) {
  const { work, processed, unmountedRef, bumpBuilt } = input;
  const { pages: current, pageSize: size, limit: chosen, key: builtKey } = work.inputs;
  const made = await Promise.all(current.map((page, i) => processed(page).catch((err: unknown) => {
    const bytes = current.reduce((sum, p) => sum + p.file.size, 0);
    throw documentFailed('ScanExportPage', err, { bytes, pages: current.length, page: i + 1, photo_bytes: page.file.size });
  })));
  throwIfAborted(signal);
  const budgetBytes = SIZE_LIMITS.find((l) => l.id === chosen)?.bytes ?? null;
  // Through the queue like every decode: a phone holds one photo's worth of pixels at a time.
  const fit = await work.enqueue(async () => (await loadPipeline()).buildScanPdf(made, { pageSize: size, budgetBytes, onProgress, signal }), 'export');
  throwIfAborted(unmountedRef.current ? AbortSignal.abort() : signal);
  const builtAs = builtKey as string;
  if (fit.metTarget) work.missedKeys.delete(builtAs);
  else work.missedKeys.add(builtAs);
  work.keepShown({ key: builtAs, pages: fit.pages.map((page: BuiltPage) => ({ url: URL.createObjectURL(page.blob), place: page.place })) });
  bumpBuilt();
  return { blob: fit.blob, pageCount: current.length };
}

/** The PDF prepared for the current pages and settings, and the download flow over it. */
export function useScanExport(input: ScanExportInput) {
  const { pages, failedIds, pageSize, limit, customName, defaultName, work, setAnnouncement, quietPolicy, navigate } = input;
  const key = exportKeyFor(pages, failedIds, pageSize, limit);
  work.inputs = { pages, pageSize, limit, key };
  const prepared = usePreparedOutput({
    key,
    quietPolicy,
    build: (signal, onProgress) => buildScan(input, signal, onProgress),
    ...buildFailureReport('pdf_tool_run', 'prepare_scan', () => {
      const photos = work.inputs.pages;
      return { bytes: photos.reduce((sum, page) => sum + page.file.size, 0), pages: photos.length, files: photos.length };
    }),
  });

  const outputName = customName ?? defaultName;
  const fileName = `${outputName}.pdf`;
  const downloadFlow = useDownloadFlow({
    from: 'scan-to-pdf',
    prepared,
    fileName,
    // A photo that could not be read holds the PDF back: Download says so instead of preparing for good.
    blocked: prepared.status === 'error' || failedIds.length > 0 ? 'error' : null,
    announce: setAnnouncement,
    messages: { ready: t.readyAnnouncement, shared: t.sharedSuccessfully, canceled: t.sharingCanceled, shareError: t.shareError },
    navigate,
  });
  work.resetDownloadFlow = downloadFlow.reset;
  // The PDF is already built once ready, so Save to Drive sends that very blob: what Download gives is what Drive gets.
  const { blob } = prepared;
  const buildForDrive = useCallback(async () => (blob ? { blob, fileName } : null), [blob, fileName]);
  const drive = useSaveToDrive({ tool: 'scan-to-pdf', build: buildForDrive, generation: prepared.generation, ready: prepared.status === 'ready' && failedIds.length === 0 });
  return { key, prepared, outputName, fileName, downloadFlow, drive };
}
