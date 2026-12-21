import { describe, expect, it } from 'vitest';
import { toCodeLoadFacts, type ResourceLike } from './codeLoadFacts.ts';

const O = 'https://pdkef.com';
const entry = (path: string, over: Partial<ResourceLike> = {}): ResourceLike => ({
  name: `${O}${path}`, startTime: 1000, responseStart: 1200, duration: 1500, transferSize: 300_000, decodedBodySize: 900_000, workerStart: 0, ...over,
});

// PDK-170: a Redact open waited 20 s on pdf.js and the report could not say whether the network was the cause.
describe('toCodeLoadFacts', () => {
  it('says the file waited on had not finished arriving: Resource Timing has no entry until its last byte', () => {
    const facts = toCodeLoadFacts('pdfjs', [entry('/_astro/Redact.Ab1.js')], { effectiveType: '3g', rtt: 450, downlink: 1.45 }, 'installing');
    expect(facts).toEqual({ code_wait: 'pending', code_from: 'network', net_type: '3g', net_rtt: 'under_500ms', net_down: 'under_5mbps', sw_copy: 'installing' });
  });

  it('bands a finished file: response start, duration, bytes, and where it came from', () => {
    const facts = toCodeLoadFacts('pdfjs', [entry('/shared/pdf.js', { responseStart: 13_000, duration: 19_000, transferSize: 120_000 })], undefined, 'ready');
    expect(facts).toMatchObject({ code_wait: 'network', code_ttfb: 'over_10s', code_ms: 'over_10s', code_kb: 'under_1mb', code_from: 'none', sw_copy: 'ready' });
    expect(facts).not.toHaveProperty('net_type');
  });

  it('tells the service worker, the HTTP cache and the network apart', () => {
    const sw = toCodeLoadFacts('pdfjs', [entry('/shared/pdf.js', { workerStart: 1001, transferSize: 0 })], undefined, 'ready');
    const cache = toCodeLoadFacts('pdfjs', [entry('/shared/pdf.js', { transferSize: 0 })], undefined, 'none');
    expect(sw.code_wait).toBe('sw');
    expect(cache.code_wait).toBe('http_cache');
  });

  it("finds pdf.js's worker by its chunk name, and sums how the page's other code arrived", () => {
    const entries = [
      entry('/_astro/pdfjsWorker-DHnIa5-s.js', { duration: 50, responseStart: 1010, transferSize: 0 }),
      entry('/shared/site.js', { workerStart: 1 }),
      entry('/pdfjs-dist-wasm/openjpeg.wasm'),
      entry('/fonts/x.woff2'),
      { ...entry('/x'), name: 'https://elsewhere.test/_astro/a.js' },
    ];
    expect(toCodeLoadFacts('pdfjs_worker', entries, undefined, 'unknown')).toMatchObject({
      code_wait: 'http_cache', code_ttfb: 'under_100ms', code_ms: 'under_100ms', code_kb: 'none', code_from: 'mixed',
    });
  });

  it('carries no address, name or exact number of anything', () => {
    const facts = toCodeLoadFacts('pdfjs', [entry('/shared/pdf.js'), entry('/_astro/a.js')], { effectiveType: '4g', rtt: 50, downlink: 10 }, 'waiting');
    for (const value of Object.values(facts)) expect(String(value)).toMatch(/^[a-z0-9_]+$/);
    expect(JSON.stringify(facts)).not.toMatch(/pdkef|\.js|300000|900000/);
  });
});
