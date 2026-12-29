import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportTrace } from './exportTrace.ts';

const START = { bytes: 5000, pages: 9, elements: 3, pictures: false };

describe('exportTrace', () => {
  it('reports the phase, progress and silence in a fixed key order', () => {
    let t = 1000;
    const trace = exportTrace(START, () => t);
    trace.phase('parse');
    t = 1500;
    expect(Object.keys(trace.facts())).toEqual(['phase', 'progress_pct', 'silent_ms', 'pages', 'bytes', 'elements', 'pictures']);
    expect(trace.facts()).toMatchObject({ phase: 'parse', progress_pct: 0, silent_ms: 500, pages: 9, bytes: 5000, elements: 3, pictures: false });
    trace.pages(4, 1);
    trace.phase('pages');
    t = 2000;
    trace.page(1);
    t = 2300;
    expect(Object.keys(trace.facts())).toEqual(['phase', 'progress_pct', 'silent_ms', 'pages', 'covered_pages', 'bytes', 'elements', 'pictures']);
    expect(trace.facts()).toMatchObject({ phase: 'pages', progress_pct: 25, silent_ms: 300, pages: 4, covered_pages: 1 });
  });

  it('adds up the time of each step, ending the last when the build returns', () => {
    let t = 0;
    const trace = exportTrace(START, () => t);
    t = 100; trace.phase('parse');
    t = 120; trace.phase('delete');
    t = 150; trace.phase('parse');
    t = 170; trace.phase('pdfjs_open');
    t = 200; trace.pages(4, 2); trace.phase('pages');
    trace.drawing({ canvas_w: 5000, canvas_h: 3000 }); trace.drawing({ canvas_w: 1000, canvas_h: 1000 });
    trace.encoded(30); trace.encoded(20); trace.blurred(40, 1_200_000); trace.blurred(25, 900_000);
    trace.rendered(200); trace.rendered(50); trace.pixelsRead(70); trace.pixelsRead(20);
    t = 700; trace.phase('assemble');
    t = 750; trace.phase('save');
    t = 900; trace.built();
    t = 5000; trace.built();
    expect(trace.timings()).toEqual({ ms: { load: 100, open: 70, draw: 500, render: 250, pixels: 90, pixels_first: 70, encode: 50, blur: 65, finish: 230 }, bytes: 5000, pages: 4, covered: 2, canvasMp: 15, blurMp: 3, boxes: 3, deleted: false, pictures: false, hidden: false });
  });

  it('counts the first pixel read of each page apart, where a put-off page drawing is waited for', () => {
    const trace = exportTrace(START);
    trace.drawing({ page: 1 }); trace.drawing({ canvas_w: 10, canvas_h: 10 }); trace.pixelsRead(900); trace.pixelsRead(10);
    trace.drawing({ page: 2 }); trace.pixelsRead(500); trace.pixelsRead(20);
    expect(trace.timings().ms).toMatchObject({ pixels: 1430, pixels_first: 1400 });
  });

  it('leaves out a step that did not happen', () => {
    let t = 0;
    const trace = exportTrace(START, () => t);
    t = 10; trace.phase('delete');
    t = 30; trace.built();
    expect(trace.timings().ms).toEqual({ load: 10, finish: 20 });
  });
});

describe('exportTrace before the page count is read', () => {
  it('says the document\'s own count, or that nobody knows it', () => {
    expect(exportTrace(START).facts().pages).toBe(9);
    expect(exportTrace(START).timings().pages).toBe(9);
    expect(exportTrace({ ...START, pages: 0 }).facts().pages).toBe('unknown');
  });
});

describe('exportTrace and a hidden tab', () => {
  const stubTab = () => {
    const tab = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: these tests run without a DOM, and only a stand-in tab can be hidden
    vi.stubGlobal('document', tab);
    return (state: string) => { tab.visibilityState = state; tab.dispatchEvent(new Event('visibilitychange')); };
  };
  afterEach(() => vi.unstubAllGlobals());

  it('remembers that the tab was hidden during the save', () => {
    const turn = stubTab();
    const trace = exportTrace(START);
    turn('hidden');
    turn('visible');
    expect(trace.timings().hidden).toBe(true);
  });

  it('stops watching once the timings are read or the run is closed', () => {
    const turn = stubTab();
    const read = exportTrace(START);
    const closed = exportTrace(START);
    read.timings();
    closed.close();
    turn('hidden');
    expect(read.timings().hidden).toBe(false);
    expect(closed.timings().hidden).toBe(false);
  });
});
