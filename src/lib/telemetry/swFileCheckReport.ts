import { reportError } from './errorReport.ts';
import { CodeError, type CodeFacts } from './diagnosedError.ts';

// Tool pages only: the service worker records which saved code files differed from the build, and a tool
// page sends them. Kept out of the site-wide script on purpose (its size budget has no room).
const MAINT_CACHE = 'maint-sw-v1';
const KEY_PREFIX = '/__maint/sw-file-check/';
const KIND = /^(?:pdfjs_worker|pdfjs|wasm|css|other)$/;
const CHECK = /^([0-9a-f]{16}):(\d+)$/;

// A served stale file ran; a kept one will run (its fresh download failed). Anything else is not reported.
type StaleFacts = { file: string; facts: CodeFacts };

/** A saved copy of one of our code files, different from this build, was served to a page. */
class StaleCodeFileServed extends CodeError {
  constructor({ file, facts }: StaleFacts) {
    super('StaleCodeFileServed', `${file} ran from a saved copy that differs from this build`, facts);
  }
}

/** A saved copy of one of our code files, different from this build, was kept because its fresh download failed. */
class StaleCodeFileKept extends CodeError {
  constructor({ file, facts }: StaleFacts) {
    super('StaleCodeFileKept', `${file} kept a saved copy that differs from this build`, facts);
  }
}

const CASES: Record<string, new (stale: StaleFacts) => CodeError> = { served: StaleCodeFileServed, kept: StaleCodeFileKept };

type Hit = { file: string; kind: string; outcome: string; have: string; want: string; from?: unknown; from_commit?: unknown; to?: unknown };

const asHit = (value: unknown): Hit | null => {
  const hit = value as Partial<Hit> | null;
  if (!hit || typeof hit !== 'object' || typeof hit.file !== 'string' || typeof hit.outcome !== 'string' || !CASES[hit.outcome]) return null;
  if (typeof hit.kind !== 'string' || !KIND.test(hit.kind) || typeof hit.have !== 'string' || typeof hit.want !== 'string') return null;
  return hit as Hit;
};

/** The error for one note: the file by name, both builds, then what its copy holds against what the build expects. */
function staleCodeError(hit: Hit): CodeError {
  const have = CHECK.exec(hit.have);
  const want = CHECK.exec(hit.want);
  // Our own code files, never the person's: their lengths stay exact under `_len`, which no size band touches.
  // Builds and sizes first, so they fit the report's 200-character message; the hashes may be left out there (whole
  // facts only, PDK-170) and stay in the event's structured facts. The file is named in the sentence.
  return new CASES[hit.outcome]!({
    file: hit.file,
    facts: {
      asset: 'sw_file',
      ...(typeof hit.from_commit === 'string' ? { from_commit: hit.from_commit } : {}),
      ...(typeof hit.from === 'string' ? { from_build: hit.from } : {}),
      ...(typeof hit.to === 'string' ? { to_build: hit.to } : {}),
      ...(have ? { have_len: Number(have[2]) } : {}),
      ...(want ? { want_len: Number(want[2]) } : {}),
      ...(have ? { have_hash: have[1]! } : {}),
      ...(want ? { want_hash: want[1]! } : {}),
      file: hit.file,
    },
  });
}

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
      const hits = Array.isArray(record?.hits) ? record.hits : [];
      for (const hit of hits.map(asHit)) {
        const key = hit ? `${hit.file}|${hit.outcome}` : '';
        if (!hit || sent.includes(key) || budget === 0) continue;
        reportError('chunk_load', staleCodeError(hit), `sw_${hit.kind}_${hit.outcome}`);
        sentNow.push(key);
        budget -= 1;
      }
      if (sentNow.length > 0) {
        await cache.put(request, new Response(JSON.stringify({ ...record, sent: [...sent, ...sentNow] })));
      }
    }
  } catch {
    // expected: this report is evidence only and must never disturb a tool page
  }
}
