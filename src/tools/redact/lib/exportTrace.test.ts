import { describe, expect, it } from 'vitest';
import { exportTrace } from './exportTrace.ts';

const START = { bytes: 5000, elements: 3, pictures: false };

describe('exportTrace', () => {
  it('reports the phase, progress and silence in a fixed key order', () => {
    let t = 1000;
    const trace = exportTrace(START, () => t);
    trace.phase('parse');
    t = 1500;
    expect(Object.keys(trace.facts())).toEqual(['phase', 'progress_pct', 'silent_ms', 'bytes', 'elements', 'pictures']);
    expect(trace.facts()).toMatchObject({ phase: 'parse', progress_pct: 0, silent_ms: 500, bytes: 5000, elements: 3, pictures: false });
    trace.pages(4, 1);
    trace.phase('pages');
    t = 2000;
    trace.page(1);
    t = 2300;
    expect(Object.keys(trace.facts())).toEqual(['phase', 'progress_pct', 'silent_ms', 'pages', 'covered_pages', 'bytes', 'elements', 'pictures']);
    expect(trace.facts()).toMatchObject({ phase: 'pages', progress_pct: 25, silent_ms: 300, pages: 4, covered_pages: 1 });
  });
});
