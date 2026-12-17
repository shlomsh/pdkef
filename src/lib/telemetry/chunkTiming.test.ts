import { describe, expect, it } from 'vitest';
import { servedChunk, type ChunkTiming } from './chunkTiming.ts';

const U = 'https://pdkef.com';
const js = { responseStatus: 200, contentType: 'text/javascript', decodedBodySize: 5000, transferSize: 1500 };

describe('servedChunk (PDK-158)', () => {
  it.each<[string, ChunkTiming[], string | undefined, ReturnType<typeof servedChunk>]>([
    ['Chromium, HTML served as a chunk', [{ name: `${U}/_astro/A.1.js`, responseStatus: 200, contentType: 'text/html', decodedBodySize: 42, transferSize: 300 }], undefined, { chunk: 'A.1.js', served: 'html', via: 'network' }],
    ['Chromium, a 404', [{ name: `${U}/_astro/A.1.js`, responseStatus: 404, contentType: 'text/plain', decodedBodySize: 0, transferSize: 200 }], undefined, { chunk: 'A.1.js', served: 'missing', via: 'network' }],
    ['Chromium, truncated looks healthy: only the name', [{ name: `${U}/_astro/A.1.js`, ...js }], 'A.1.js', { chunk: 'A.1.js', via: 'network' }],
    ['WebKit, HTML (no status or type), empty body', [{ name: `${U}/_astro/A.1.js`, transferSize: 0, decodedBodySize: 0 }], undefined, { chunk: 'A.1.js', served: 'empty', via: 'network' }],
    ['WebKit, a 404 by name', [{ name: `${U}/_astro/A.1.js`, transferSize: 0, decodedBodySize: 0 }], 'A.1.js', { chunk: 'A.1.js', served: 'empty', via: 'network' }],
    ['the insights script is ignored', [{ name: `${U}/_vercel/insights/script.js`, responseStatus: 404, decodedBodySize: 0 }], undefined, undefined],
    ['healthy entries', [{ name: `${U}/_astro/A.1.js`, ...js }, { name: `${U}/site/entry.js`, ...js }], undefined, undefined],
    ['a query and hash are stripped', [{ name: `${U}/shared/pdf.js?v=2#x`, responseStatus: 410 }], undefined, { chunk: 'pdf.js', served: 'missing', via: 'network' }],
    ['a fileName with no entry', [], 'B.js', { chunk: 'B.js' }],
    ['a fileName picks its entry, not a failed neighbour', [{ name: `${U}/_astro/A.js`, ...js }, { name: `${U}/_astro/B.js`, responseStatus: 404 }], 'A.js', { chunk: 'A.js', via: 'network' }],
    ['the last of two entries of one file', [{ name: `${U}/_astro/A.js`, responseStatus: 404 }, { name: `${U}/_astro/A.js`, ...js }], 'A.js', { chunk: 'A.js', via: 'network' }],
    ['without a name, one failed entry among healthy ones', [{ name: `${U}/_astro/A.js`, ...js }, { name: `${U}/_astro/B.js`, contentType: 'text/html' }, { name: `${U}/_astro/C.js`, ...js }], undefined, { chunk: 'B.js', served: 'html', via: 'network' }],
    ['without a name, two failed-looking entries name nobody', [{ name: `${U}/_astro/A.js`, responseStatus: 500 }, { name: `${U}/_astro/B.js`, contentType: 'text/html' }], undefined, undefined],
    ['via worker', [{ name: `${U}/_astro/A.js`, contentType: 'text/html', workerStart: 12 }], undefined, { chunk: 'A.js', served: 'html', via: 'worker' }],
    ['via cache, by delivery type', [{ name: `${U}/_astro/A.js`, ...js, deliveryType: 'cache' }], 'A.js', { chunk: 'A.js', via: 'cache' }],
    ['via cache, zero transfer with a body', [{ name: `${U}/_astro/A.js`, ...js, transferSize: 0 }], 'A.js', { chunk: 'A.js', via: 'cache' }],
  ])('%s', (_label, entries, fileName, expected) => {
    expect(servedChunk(entries, fileName)).toEqual(expected);
  });
});
