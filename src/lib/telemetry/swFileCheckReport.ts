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

// Leave room under the page's error cap (MAX_REPORTS_PER_PAGE) for real errors.
const MAX_SENDS_PER_PAGE = 3;

type CheckRecord = { hits?: unknown; sent?: unknown };
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []);

// The record is evidence and is never deleted: a page that cannot send (offline, over the page cap, deduped)
// must leave it for a later page. `sent` remembers which hits already went out.
export async function reportSavedFileChecks(): Promise<void> {
  try {
    if (done || typeof caches === 'undefined' || navigator.onLine === false) return;
    done = true;
    const cache = await caches.open(MAINT_CACHE);
    let budget = MAX_SENDS_PER_PAGE;
    for (const request of await cache.keys()) {
      if (budget === 0) break;
      if (!new URL(request.url).pathname.startsWith(KEY_PREFIX)) continue;
      let record: CheckRecord | null = null;
      try {
        record = (await (await cache.match(request))?.json()) as CheckRecord | null;
      } catch {
        // expected: an unreadable record is skipped and left in place
        continue;
      }
      const sent = strings(record?.sent);
      const sentNow: string[] = [];
      for (const hit of strings(record?.hits)) {
        const match = HIT.exec(hit);
        if (!match || sent.includes(hit) || budget === 0) continue;
        const error = new Error('saved code file differs from the build');
        error.name = 'SavedFileMismatch';
        reportError('chunk_load', error, `sw_${match[1]}_${match[2]}_${match[3]}`);
        sentNow.push(hit);
        budget -= 1;
      }
      if (sentNow.length > 0) {
        await cache.put(request, new Response(JSON.stringify({ ...record, v: 1, hits: strings(record?.hits), sent: [...sent, ...sentNow] })));
      }
    }
  } catch {
    // expected: this report is evidence only and must never disturb a tool page
  }
}
