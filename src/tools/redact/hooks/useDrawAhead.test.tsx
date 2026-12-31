// @vitest-environment jsdom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import { createPictureStore, marksKey, type PictureStore } from '../lib/pictureStore.ts';
import { watchQuiet } from '../lib/quietMoment.ts';
import { drawPageAhead } from '../lib/redact.js';
import type { RedactElement } from '../lib/redactElements.ts';
import { workAhead, resetWorkAhead } from '../lib/workAhead.ts';
import type { RedactState } from '../state/redactState.ts';
import useDrawAhead from './useDrawAhead.ts';

vi.mock('../lib/redact.js', { spy: true });
vi.mock('../lib/quietMoment.ts', { spy: true });
vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

const PAGES = 60;
const mark = (pageIndex: number, rest: object = {}) => ({ id: `m${pageIndex}`, type: 'blur', pageIndex, left: 1, top: 1, width: 5, height: 5, strength: 0.3, ...rest }) as unknown as RedactElement;
const everyPage = () => Array.from({ length: PAGES }, (_, page) => mark(page));

describe('useDrawAhead (PDK-300)', () => {
  const file = new File([], 'a.pdf');
  const source = new ArrayBuffer(8);
  const pdfDocument = { numPages: PAGES };
  let container: HTMLDivElement;
  let kept: PictureStore;
  let stop: () => void;
  /** Lets one page at a time be drawn. */
  let finish: ((bytes?: number) => void)[];

  function Harness({ state }: { state: RedactState }) {
    stop = useDrawAhead({ state, kept, getSource: () => source });
    return null;
  }
  const show = (elements: RedactElement[], { at = 'idle', ...rest }: { at?: string; picturesOnly?: boolean; file?: File } = {}) => act(async () => {
    render(h(Harness, { state: { document: { file, pdfDocument, picturesOnly: false, ...rest }, edits: { elements }, save: { at } } as unknown as RedactState }), container);
  });
  const drawn = () => vi.mocked(drawPageAhead).mock.calls.map(([, page]) => page);
  const drawNext = async (bytes?: number) => {
    const before = finish.length;
    await waitUntil(() => finish.length > 0);
    finish.shift()!(bytes);
    await drainPromises();
    return before;
  };

  beforeEach(() => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a computer is what the policy draws ahead on, and jsdom's screen has no size
    vi.stubGlobal('screen', { width: 1440, height: 900 });
    finish = [];
    kept = createPictureStore(1000);
    resetWorkAhead();
    container = document.createElement('div');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the quiet time has its own test; here it is always quiet
    vi.mocked(watchQuiet).mockImplementation(() => ({ wait: async () => {}, stop: () => {} }));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: when a page is done is the subject; the drawing itself is tested in redact.test.js
    vi.mocked(drawPageAhead).mockImplementation((_doc, _page, _marks, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
      finish.push((bytes = 10) => resolve({ jpeg: new Uint8Array(bytes), width: 1, height: 1, renderMs: 1, encodeMs: 1 }));
    }));
  });
  afterEach(() => {
    act(() => { render(null, container); });
    vi.mocked(drawPageAhead).mockReset();
    vi.mocked(watchQuiet).mockReset();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('draws page after page once a long wait is predicted, and keeps each where the save looks', async () => {
    const marks = everyPage();
    await show(marks);
    await drawNext();
    await drawNext();
    await waitUntil(() => drawn().length === 3);
    expect(drawn()).toEqual([0, 1, 2]);
    expect(kept.take(1, marksKey([marks[1]]))?.ahead).toBe(true);
    expect(workAhead()).toMatchObject({ ahead_drawn: '2_10' });
  });

  it.each<[string, () => RedactElement[], object]>([
    ['a short wait', () => [mark(0), mark(1)], {}],
    ['a file with something deleted', () => [...everyPage(), mark(1, { id: 'd', type: 'delete' })], {}],
    ['a file saved as pictures only', everyPage, { picturesOnly: true }],
    ['a JPG', everyPage, { file: new File([], 'a.jpg', { type: 'image/jpeg' }) }],
    ['a save on its way', everyPage, { at: 'making' }],
    ['a copy that failed', everyPage, { at: 'failed' }],
    ['a copy held back', everyPage, { at: 'held' }],
  ])('does nothing at all for %s', async (_, marks, rest) => {
    await show(marks(), rest);
    await drainPromises();
    expect(watchQuiet).not.toHaveBeenCalled();
    expect(drawPageAhead).not.toHaveBeenCalled();
  });

  it('does nothing on a phone, which the policy leaves out', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the screen is the device's, not the test's
    vi.stubGlobal('screen', { width: 390, height: 844 });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no media queries
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    await show(everyPage());
    expect(watchQuiet).not.toHaveBeenCalled();
  });

  it('gives up the page it is on at an edit, and leaves the edited page for the save', async () => {
    const marks = everyPage();
    await show(marks);
    await drawNext();
    await waitUntil(() => drawn().length === 2);
    const { signal } = vi.mocked(drawPageAhead).mock.lastCall![3];
    const moved = marks.map((el) => (el.pageIndex === 1 ? { ...el, left: 9 } as RedactElement : el));
    await show(moved);
    expect(signal.aborted).toBe(true);
    await waitUntil(() => drawn().length === 3);
    expect(drawn()).toEqual([0, 1, 2]);
    expect(kept.missing(source, moved.slice(0, 2))).toEqual([moved[1]]);
    expect(reportError).not.toHaveBeenCalled();
  });

  it('keeps nothing of a page that was finished after the save began', async () => {
    const marks = everyPage();
    await show(marks);
    await waitUntil(() => finish.length === 1);
    stop();
    finish[0]();
    await drainPromises();
    expect(kept.missing(source, marks)).toHaveLength(PAGES);
    expect(drawn()).toEqual([0]);
  });

  it('never charges a new file for the page of the one before', async () => {
    await show(everyPage());
    await waitUntil(() => finish.length === 1);
    resetWorkAhead();
    await show([], { file: new File([], 'b.pdf') });
    await drainPromises();
    expect(workAhead()).toEqual({});
  });

  it('stops when there is no room for more', async () => {
    await show(everyPage());
    await drawNext(900);
    await waitUntil(() => finish.length === 1);
    await drawNext(200);
    expect(drawn()).toEqual([0, 1]);
    // Nor does an edit make it draw a page to throw it away.
    await show([...everyPage(), mark(3, { id: 'new' })]);
    await drainPromises();
    expect(drawn()).toEqual([0, 1]);
  });

  it('ends quietly for the person when a page cannot be drawn, and reports it once', async () => {
    vi.mocked(drawPageAhead).mockReset();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a page that fails to draw
    vi.mocked(drawPageAhead).mockImplementation(() => Promise.reject(new Error('no canvas')));
    await show(everyPage());
    await waitUntil(() => vi.mocked(reportError).mock.calls.length === 1);
    expect(reportError).toHaveBeenCalledWith('redact', expect.objectContaining({ name: 'RedactDrawAheadFailed' }), 'draw_ahead');
    expect(drawn()).toEqual([0]);
  });
});
