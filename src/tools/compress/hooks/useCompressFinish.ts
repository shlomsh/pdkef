import type { PreparedOutput } from '#lib/output/usePreparedOutput.ts';
import { useDownloadFlow } from '#shell/pageWorkspace/useDownloadFlow.ts';
import type { AnalyticsTool } from '#lib/telemetry/productAnalytics.ts';
import type { CompressMessages } from '../messages';
import { batchFileName, batchName as nameBatch } from '../lib/batchView.ts';
import { useImageBatch } from './useImageBatch.ts';

interface CompressFinishInput {
  t: CompressMessages;
  kind: 'pdf' | 'image' | null;
  /** The single file's build; a passthrough is the input itself, so there is nothing to deliver or share. */
  prepared: Pick<PreparedOutput, 'status' | 'blob' | 'url' | 'generation' | 'prepareNow'> & { passthrough: boolean };
  fileName: string;
  setAnnouncement: (message: string) => void;
  /** The page this flow belongs to, 'compress' or 'compress-image': the name its hand-offs and events carry. */
  analyticsTool: AnalyticsTool;
}

/**
 * The one Download, Share and phone bar both halves of the tool deliver through: the single file's build,
 * or (COMP-04) a set of photos compressed one after another to one target, delivered as one zip.
 */
export function useCompressFinish({ t, kind, prepared, fileName, setAnnouncement, analyticsTool }: CompressFinishInput) {
  const batch = useImageBatch();
  const batchName = nameBatch(t.batchLabel, batch.summary.total);
  const flow = useDownloadFlow({
    from: analyticsTool,
    prepared: batch.active ? batch.prepared : { status: prepared.status, blob: prepared.passthrough ? null : prepared.blob, url: prepared.url, parts: null, generation: prepared.generation, prepareNow: prepared.prepareNow },
    fileName: batch.active ? batchFileName(t.batchLabel, batch.summary.total, batch.prepared.parts) : fileName,
    blocked: (batch.active ? batch.prepared.status : prepared.status) === 'error' ? 'error' : null,
    announce: (message) => { if (message) setAnnouncement(message); },
    messages: {
      ready: t.readyAnnouncement,
      shared: batch.active ? t.batchSharedSuccessfully : kind === 'image' ? t.imageSharedSuccessfully : t.sharedSuccessfully,
      canceled: batch.active ? t.batchSharingCanceled : kind === 'image' ? t.imageSharingCanceled : t.sharingCanceled,
      shareError: t.shareError,
    },
  });
  return { flow, batch, batchName };
}
