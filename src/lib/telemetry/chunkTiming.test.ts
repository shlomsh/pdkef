import { describe, expect, it } from 'vitest';
import { failedChunk, type ChunkTiming } from './chunkTiming.ts';

const U = 'https://pdkef.com';
const js = { responseStatus: 200, contentType: 'text/javascript', decodedBodySize: 5000 };

describe('failedChunk (PDK-158)', () => {
  it.each<[string, ChunkTiming[], string | undefined, string | undefined]>([
    ['Chromium, HTML served as a chunk', [{ name: `${U}/_astro/A.1.js`, responseStatus: 200, contentType: 'text/html', decodedBodySize: 42 }], undefined, 'A.1.js'],
    ['Chromium, a 404', [{ name: `${U}/_astro/A.1.js`, responseStatus: 404, contentType: 'text/plain', decodedBodySize: 0 }], undefined, 'A.1.js'],
    ['WebKit, no status or type, empty body', [{ name: `${U}/_astro/A.1.js`, decodedBodySize: 0 }], undefined, 'A.1.js'],
    ['a name from the error is returned as is', [{ name: `${U}/_astro/A.1.js`, ...js }], 'A.1.js', 'A.1.js'],
    ['a name with no entry', [], 'B.js', 'B.js'],
    ['the insights script is ignored', [{ name: `${U}/_vercel/insights/script.js`, responseStatus: 404, decodedBodySize: 0 }], undefined, undefined],
    ['healthy entries', [{ name: `${U}/_astro/A.1.js`, ...js }, { name: `${U}/site/entry.js`, ...js }], undefined, undefined],
    ['a query and hash are stripped', [{ name: `${U}/shared/pdf.js?v=2#x`, responseStatus: 410 }], undefined, 'pdf.js'],
    ['with no name, one failed entry among healthy ones', [{ name: `${U}/_astro/A.js`, ...js }, { name: `${U}/_astro/B.js`, contentType: 'text/html' }, { name: `${U}/_astro/C.js`, ...js }], undefined, 'B.js'],
    ['with no name, two failed-looking entries name nobody', [{ name: `${U}/_astro/A.js`, responseStatus: 500 }, { name: `${U}/_astro/B.js`, contentType: 'text/html' }], undefined, undefined],
  ])('%s', (_label, entries, fileName, expected) => {
    expect(failedChunk(entries, fileName)).toBe(expected);
  });
});
