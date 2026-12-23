import { useOutputNameOverride } from '#shell/useOutputNameOverride.ts';
import { useSaveToDrive } from '#shell/pageWorkspace/useSaveToDrive.ts';
import { usePdfShare } from '#lib/output/usePdfShare.js';
import { useLatestRun } from '#lib/hooks/useLatestRun.ts';
import { useStallWatch } from '#lib/hooks/useStallWatch.ts';
import { useDownloadDone } from '../components/DownloadDone.tsx';
import { buildHandler, downloadHandler, shareHandler, type BuildInput } from '../lib/export/download.ts';
import { HighlightExportStalled } from '../lib/export/highlightExportStalled.ts';
import { useHighlightShare } from './useHighlightShare.ts';

/** What Download saves as (`highlighted_<name>` until the person types their own in the identity row), what the last download said, and the three ways a finished file leaves: Download, Share and Save to Google Drive. */
export function useHighlightOutput(file: File | null, revision: number, source: Omit<BuildInput, 'outputName'>, setAnnouncement: (message: string) => void) {
  const { parts, identityRename } = useOutputNameOverride(file, { prefix: 'highlighted_' });
  const share = usePdfShare();
  const latest = useLatestRun();
  const done = useDownloadDone(file, revision);
  const input = { ...source, outputName: file ? parts.fileName : undefined };
  // PDK-168: a download, share or Drive save still being made after a minute is reported.
  const stall = useStallWatch('pdf_tool_run', 'stall_export_highlighted', () => new HighlightExportStalled({ limitMs: 60_000 }),
    () => ({ bytes: source.bytes()?.byteLength ?? file?.size ?? 0, pages: source.pages ?? 0, marks: source.elements.length }));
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
  return { parts, identityRename, done, download: watched(downloadHandler({ ...input, save: share.download, latest })), shareProps, drive };
}
