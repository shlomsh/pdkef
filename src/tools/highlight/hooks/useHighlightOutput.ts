import { useRef, useState } from 'preact/hooks';
import { useOutputNameOverride } from '#shell/useOutputNameOverride.ts';
import { useSaveToDrive } from '#shell/pageWorkspace/useSaveToDrive.ts';
import { usePdfShare } from '#lib/output/usePdfShare.js';
import { useLatestRun } from '#lib/hooks/useLatestRun.ts';
import { useStallWatch } from '#lib/hooks/useStallWatch.ts';
import { known } from '#lib/telemetry/failed.ts';
import { isOutOfMemory, outOfMemoryLine } from '#lib/telemetry/outOfMemory.ts';
import type { ExportTrace } from '../lib/export/exportTrace.ts';
import { useHighlightShellMessages } from '../state/highlightMessagesContext.tsx';
import { useDownloadDone } from '../components/DownloadDone.tsx';
import { buildHandler, downloadHandler, shareHandler, type BuildInput } from '../lib/export/download.ts';
import { HighlightExportStalled } from '../lib/export/highlightExportStalled.ts';
import { useHighlightShare } from './useHighlightShare.ts';

/** What Download saves as (`highlighted_<name>` until the person types their own in the identity row), what the last download said, and the three ways a finished file leaves: Download, Share and Save to Google Drive. */
export function useHighlightOutput(file: File | null, revision: number, source: Omit<BuildInput, 'outputName'>, setAnnouncement: (message: string) => void) {
  const shellT = useHighlightShellMessages();
  const { parts, identityRename } = useOutputNameOverride(file, { prefix: 'highlighted_' });
  const share = usePdfShare();
  const latest = useLatestRun();
  const done = useDownloadDone(file, revision);
  const trace = useRef<ExportTrace>({ stage: 'load_code' }).current;
  const input = { ...source, outputName: file ? parts.fileName : undefined, trace };
  // A Download that made nothing says so, until the next one or the next change.
  const [failedAt, setFailedAt] = useState<{ file: File | null; revision: number; outOfMemory: boolean } | null>(null);
  // PDK-168: a download, share or Drive save still being made after a minute is reported.
  const stall = useStallWatch('pdf_tool_run', 'stall_export_highlighted', () => new HighlightExportStalled({ limitMs: 60_000, bytes: known(source.bytes()?.byteLength ?? file?.size), pages: known(source.pages) }),
    () => ({ marks: source.elements.length, ...(trace as object) }));
  const watched = <A extends unknown[], R>(run: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
    const release = stall.arm();
    try {
      return await run(...args);
    } finally {
      release();
    }
  };
  const shareProps = useHighlightShare({
    share,
    prepareFile: watched(shareHandler({ ...input, prepare: share.prepare })),
    resetKey: `${file?.name}|${file?.size}|${file?.lastModified}|${revision}|${parts.fileName}`,
    setAnnouncement,
  });
  const drive = useSaveToDrive({ tool: 'highlight-pdf', build: watched(buildHandler(input)), generation: revision, ready: !!file });
  // The watch ends where the file leaves: a save sheet can stay open as long as the person likes.
  const save = watched(downloadHandler({ ...input, save: (blob, name) => { stall.disarm(); return share.download(blob, name); }, latest, onFailed: (error) => setFailedAt({ file, revision, outOfMemory: isOutOfMemory(error) }) }));
  const download = () => {
    setFailedAt(null);
    return save();
  };
  const downloadFailed = failedAt?.file === file && failedAt.revision === revision;
  const downloadFailure = downloadFailed && failedAt.outOfMemory ? outOfMemoryLine(shellT.outOfMemory, file?.size ?? 0) : null;
  return { parts, identityRename, done, download, downloadFailed, downloadFailure, shareProps, drive };
}
