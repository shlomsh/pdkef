// The chunk_load drop's extra fields (PDK-158): which of our code files failed and how it was served.
// Loaded on demand by errorReport.ts, so no other page carries the file-name and timing readers. Pure apart from the timing read.
import { chunkFileName } from './chunkFileName.ts';
import { servedChunk, type ChunkTiming } from './chunkTiming.ts';
import type { DropServed, DropVia } from './errorReportSchema.ts';

export { readChunkTimings } from './chunkTiming.ts';

export type ChunkDropFields = { chunk?: string; served?: DropServed; via?: DropVia };

/** The name the error gave, refined by the timing entry for it (or for the one failed script when the error named none). */
export function chunkDropFields(error: unknown, timing: readonly ChunkTiming[]): ChunkDropFields {
  const named = chunkFileName(error);
  const seen = servedChunk(timing, named);
  const chunk = seen?.chunk ?? named;
  return { ...(chunk ? { chunk } : {}), ...(seen?.served ? { served: seen.served } : {}), ...(seen?.via ? { via: seen.via } : {}) };
}
