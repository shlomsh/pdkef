import { reportError } from './errorReport.ts';

// Tool pages only: the service worker records which saved code files differed from the build, and a tool
// page sends them. Kept out of the site-wide script on purpose (its size budget has no room).
const MAINT_CACHE = 'maint-sw-v1';
const KEY_PREFIX = '/__maint/sw-file-check/';
const HIT = /^(pdfjs_worker|pdfjs|wasm|css|other):(copy|serve):(shorter|same|longer)$/;

let done = false;

/** @testSeam Lets a test run the once-per-page report again. */
export function resetSavedFileChecksForTest(): void {
  done = false;
}

export async function reportSavedFileChecks(): Promise<void> {
  try {
    if (done || typeof caches === 'undefined') return;
    done = true;
    const cache = await caches.open(MAINT_CACHE);
    for (const request of await cache.keys()) {
      if (!new URL(request.url).pathname.startsWith(KEY_PREFIX)) continue;
      let record: { hits?: unknown } | null = null;
      try {
        record = (await (await cache.match(request))?.json()) as { hits?: unknown } | null;
      } catch {
        // expected: an unreadable record is dropped below
      }
      for (const hit of Array.isArray(record?.hits) ? record.hits : []) {
        const match = typeof hit === 'string' ? HIT.exec(hit) : null;
        if (!match) continue;
        const error = new Error('saved code file differs from the build');
        error.name = 'SavedFileMismatch';
        reportError('chunk_load', error, `sw_${match[1]}_${match[2]}_${match[3]}`);
      }
      await cache.delete(request);
    }
  } catch {
    // expected: this report is evidence only and must never disturb a tool page
  }
}
