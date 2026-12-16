// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { exportTrace } from './exportTrace.ts';

function setVisibility(state: 'hidden' | 'visible') {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot hide a page
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
}
afterEach(() => {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: restore jsdom's own value
  delete (document as { visibilityState?: unknown }).visibilityState;
});

const START = { bytes: 5000, elements: 3, pictures: false };

describe('exportTrace', () => {
  it('reports the phase, progress and silence in a fixed key order', () => {
    let t = 1000;
    const trace = exportTrace(START, () => t);
    trace.phase('parse');
    t = 1500;
    expect(Object.keys(trace.facts())).toEqual(['phase', 'progress_pct', 'silent_ms', 'bytes', 'elements', 'hidden', 'hidden_ms', 'pictures']);
    expect(trace.facts()).toMatchObject({ phase: 'parse', progress_pct: 0, silent_ms: 500, bytes: 5000, elements: 3, hidden: false, hidden_ms: 0, pictures: false });
    trace.pages(4, 1);
    trace.phase('pages');
    t = 2000;
    trace.page(1);
    t = 2300;
    expect(Object.keys(trace.facts())).toEqual(['phase', 'progress_pct', 'silent_ms', 'pages', 'covered_pages', 'bytes', 'elements', 'hidden', 'hidden_ms', 'pictures']);
    expect(trace.facts()).toMatchObject({ phase: 'pages', progress_pct: 25, silent_ms: 300, pages: 4, covered_pages: 1 });
    trace.end();
  });

  it('counts the time the tab was hidden, and stops listening at end', () => {
    let t = 0;
    const trace = exportTrace(START, () => t);
    t = 100;
    setVisibility('hidden');
    t = 400;
    expect(trace.facts()).toMatchObject({ hidden: true, hidden_ms: 300 });
    setVisibility('visible');
    t = 900;
    expect(trace.facts()).toMatchObject({ hidden: false, hidden_ms: 300 });
    setVisibility('hidden');
    t = 1000;
    trace.end();
    setVisibility('visible');
    t = 2000;
    expect(trace.facts().hidden_ms).toBe(300 + 100);
  });

  it('counts a tab that is hidden from the start', () => {
    setVisibility('hidden');
    let t = 0;
    const trace = exportTrace(START, () => t);
    t = 250;
    expect(trace.facts()).toMatchObject({ hidden: true, hidden_ms: 250 });
    trace.end();
  });
});
