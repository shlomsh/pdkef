// Which of our code files failed to load and what came back for it (PDK-158), read from the browser's
// resource timing, because the error's message often holds no URL and Chromium words HTML and a 404
// alike. Only a bare file name and two closed words leave the device. Pure.
import { ourScriptName } from './chunkFileName.ts';
import type { DropServed, DropVia } from './errorReportSchema.ts';

export type ChunkTiming = { name: string; responseStatus?: number; contentType?: string; decodedBodySize?: number; transferSize?: number; workerStart?: number; deliveryType?: string };

const looksFailed = (e: ChunkTiming) =>
  (e.responseStatus ?? 0) >= 400 || (!!e.contentType && !/javascript|ecmascript/i.test(e.contentType)) || e.decodedBodySize === 0;

function servedOf(e: ChunkTiming): DropServed | undefined {
  if (e.contentType && /html/i.test(e.contentType)) return 'html';
  if (e.responseStatus === 404 || e.responseStatus === 410) return 'missing';
  return e.decodedBodySize === 0 ? 'empty' : undefined;
}

function viaOf(e: ChunkTiming): DropVia {
  if ((e.workerStart ?? 0) > 0) return 'worker';
  return e.deliveryType === 'cache' || (e.transferSize === 0 && (e.decodedBodySize ?? 0) > 0) ? 'cache' : 'network';
}

/**
 * The chunk that failed and how it was served: the last of our script entries named `fileName`, or, with no name, the one that looks failed (none when two or more do).
 * Undefined when nothing fits. Entries outside `/_astro/`, `/site/` and `/shared/` are ignored.
 */
export function servedChunk(entries: readonly ChunkTiming[], fileName?: string): { chunk: string; served?: DropServed; via?: DropVia } | undefined {
  let found: { chunk: string; entry: ChunkTiming } | undefined;
  let matches = 0;
  for (const entry of entries) {
    const chunk = ourScriptName(entry.name);
    if (chunk && (fileName ? chunk === fileName : looksFailed(entry))) {
      found = { chunk, entry };
      matches++;
    }
  }
  // With no name, two failed-looking entries could be an unrelated earlier failure: name nobody.
  if (!fileName && matches > 1) return undefined;
  if (!found) return fileName ? { chunk: fileName } : undefined;
  const served = servedOf(found.entry);
  return { chunk: found.chunk, ...(served ? { served } : {}), via: viaOf(found.entry) };
}

/** The page's resource timing entries as `ChunkTiming`; empty when the browser has none. Never throws. */
export function readChunkTimings(): ChunkTiming[] {
  try {
    if (typeof performance === 'undefined' || !performance.getEntriesByType) return [];
    return (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).map((e) => ({
      name: e.name,
      responseStatus: e.responseStatus,
      contentType: (e as { contentType?: string }).contentType,
      decodedBodySize: e.decodedBodySize,
      transferSize: e.transferSize,
      workerStart: e.workerStart,
      deliveryType: (e as { deliveryType?: string }).deliveryType,
    }));
  } catch {
    // expected: resource timing is optional, a browser without it leaves the drop with the name the error gave
    return [];
  }
}
