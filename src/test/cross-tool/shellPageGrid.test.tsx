// @ts-nocheck - test-only, mirrors PdfMergeTool.test.tsx's untyped style
import { render } from 'preact';
import { createRef } from 'preact';
import { act } from 'preact/test-utils';
import { PDFArray, PDFDocument, PDFName, PDFRef } from '@cantoo/pdf-lib';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Sortable from 'sortablejs';
import { setScreen } from '../support/screen.ts';
// Asserts the .action class on the save link: a cell action is styled as one of the card's actions.
import styles from '#shell/pageGrid/PageGrid.module.css';
import { cellActionStyles } from '#shell/pageGrid/PageCellActions.tsx';
import PageGrid from '#shell/pageGrid/PageGrid.tsx';
import { cellEdge } from '#shell/pageGrid/useCellEdges.ts';
import { LONG_PRESS_MS } from '#shell/pageGrid/usePageLongPress.ts';
import { planForFile } from '#lib/pages/pagePlan.ts';
import { englishMergeMessages } from '../../tools/merge/messages';
import * as thumbnailsLib from '#lib/pdf/thumbnails.js';
import { getPdfjs } from '#lib/pdf/loadPdfjs.js';
import { renderPageToCanvas } from '#lib/pdf/renderPage.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { getDocument } from 'pdfjs-dist';
import '../support/realPdfjs.ts';
import { drainPromises } from '../support/drainPromises.ts';
import { waitUntil } from '../support/waitUntil.ts';
// PageGrid opens its preview dialog through a lazy import; loading it here makes that import
// settle in one turn, so a "no dialog" check after drainPromises() sees a wrongly opened one.
import '#shell/PagePreviewDialog.tsx';

// The thumbnail source runs for real: real PDFs, the shipped pdf.js, and pages painted into jsdom's real canvas.
vi.mock('pdfjs-dist', { spy: true });
vi.mock('#lib/pdf/renderPage.js', { spy: true });
vi.mock('#lib/pdf/thumbnails.js', { spy: true });
vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

// What each file's pages measure; `wide` swaps a.pdf's for a landscape page and a 0.77 portrait one.
const PAGE_SIZES: Record<string, [number, number][]> = {
  'a.pdf': [[200, 300], [201, 300]],
  'a-wide.pdf': [[300, 200], [154, 200]],
  'b.pdf': [[210, 300], [211, 300]],
  'one-page.pdf': [[200, 300]],
  'broken-second.pdf': [[300, 200], [200, 300]],
};
const FALLBACK_SIZES: [number, number][] = [[612, 792], [612, 792]];
const pdfBytes = new Map<string, Uint8Array>();
let wide = false;

/** The loading task of every document opened so far, to see one destroyed. */
const openedTasks = () => vi.mocked(getDocument).mock.results.map((r) => r.value);

/** The pixel size of a JPEG or PNG data URL, read off its header: the size the page was really painted at. */
const imageSize = (dataUrl: string) => {
  const bytes = Buffer.from(dataUrl.split(',')[1], 'base64');
  if (dataUrl.startsWith('data:image/png')) return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
  const at = bytes.indexOf(Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08]));
  return `${bytes.readUInt16BE(at + 7)}x${bytes.readUInt16BE(at + 5)}`;
};

// A controllable IntersectionObserver: tests decide which cards are "near
// the viewport" by calling `intersect`.
let observers = [];
class FakeIntersectionObserver {
  constructor(callback) {
    this.callback = callback;
    this.targets = new Set();
    observers.push(this);
  }
  observe(target) { this.targets.add(target); }
  unobserve(target) { this.targets.delete(target); }
  disconnect() { this.targets.clear(); }
  intersect(keys) {
    const records = Array.from(this.targets)
      .filter((target) => keys.includes(target.dataset.key))
      .map((target) => ({ target, isIntersecting: true }));
    this.callback(records);
  }
}

function makeFile(name) {
  const key = wide && name === 'a.pdf' ? 'a-wide.pdf' : name;
  return new File([pdfBytes.get(PAGE_SIZES[key] ? key : 'fallback')], name, { type: 'application/pdf' });
}

// Waits on the DOM outcome (a fixed wait once let this file flake on a loaded machine).
const waitFor = (predicate, timeoutMs = 2000) => waitUntil(() => Boolean(predicate()), { timeout: timeoutMs });

// Whether every file's pages sit in one contiguous run (Merge's isGrouped,
// restated here so the shell test does not reach into a tool).
const isGrouped = (plan) => plan.every((entry, i) => plan.findIndex((p) => p.fileId === entry.fileId) === i
  || plan[i - 1].fileId === entry.fileId);

describe('PageGrid', () => {
  let container;
  let originalIO;

  beforeAll(async () => {
    for (const [name, sizes] of [...Object.entries(PAGE_SIZES), ['fallback', FALLBACK_SIZES]] as [string, [number, number][]][]) {
      const doc = await PDFDocument.create();
      for (const size of sizes) doc.addPage(size);
      pdfBytes.set(name, await doc.save());
    }
    // broken-second.pdf: the second page's entry in the page tree points at nothing, so pdf.js reads page 1 and refuses page 2.
    const broken = await PDFDocument.create();
    for (const size of PAGE_SIZES['broken-second.pdf']) broken.addPage(size);
    (broken.catalog.Pages().lookup(PDFName.of('Kids'), PDFArray)).set(1, PDFRef.of(9999, 0));
    pdfBytes.set('broken-second.pdf', await broken.save());
    // pdf.js's first document in a process loads its worker module, once and slowly; later ones are quick.
    const task = (await getPdfjs()).getDocument({ data: pdfBytes.get('fallback')!.slice() });
    await (await task.promise).getPage(1);
    await task.destroy();
    vi.mocked(thumbnailsLib.openThumbnailSource).mockClear();
    vi.mocked(getDocument).mockClear();
  }, 60_000);

  beforeEach(() => {
    setScreen({ width: 390, height: 844 }); // a phone: the grid takes its phone cell sizes
    wide = false;
    vi.mocked(thumbnailsLib.openThumbnailSource).mockClear(); // a state forced in one test must not reach the next: the real source and a clean call history
    vi.mocked(renderPageToCanvas).mockClear();
    vi.mocked(getDocument).mockClear();
    observers = [];
    originalIO = globalThis.IntersectionObserver;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no IntersectionObserver
    globalThis.IntersectionObserver = FakeIntersectionObserver;
  });

  afterEach(async () => {
    if (container) {
      // An open preview draws from the grid's document. Closing that mid-draw makes pdf.js's worker reject a promise of its own,
      // which a browser keeps on the worker's thread and jsdom, running the worker here, reports as unhandled.
      const dialog = container.querySelector('dialog');
      if (dialog) await waitFor(() => dialog.querySelector('img, [role="alert"]') !== null);
      act(() => render(null, container));
      container.remove();
      container = null;
    }
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no IntersectionObserver
    globalThis.IntersectionObserver = originalIO;
    vi.restoreAllMocks();
  });

  function mount(overrides = {}) {
    const entries = overrides.entries ?? [
      { id: 1, file: makeFile('a.pdf'), pageCount: 2, error: null },
      { id: 2, file: makeFile('b.pdf'), pageCount: 2, error: null },
    ];
    const plan = overrides.plan ?? [...planForFile(1, 2), ...planForFile(2, 2)];
    // The strip commits updaters; the harness applies each to the plan it was
    // mounted with so the tests can read the resulting plan.
    const plans = [];
    const onPlanChange = (update) => { plans.push(update(plan)); };
    const announce = vi.fn();
    const onRenderedCountChange = vi.fn();
    const onRemoveFile = vi.fn();
    const gridRef = createRef();
    container = document.createElement('div');
    document.body.appendChild(container);
    const props = {
      sources: entries,
      plan,
      onPlanChange,
      announce,
      messages: englishMergeMessages,
      labelledBy: 'page-grid-heading',
      grouped: overrides.grouped ?? isGrouped(plan),
      labelSources: true,
      gridRef,
      onRenderedCountChange,
      onRemoveFile,
      ...overrides.props,
    };
    act(() => {
      render(<PageGrid {...props} />, container);
    });
    const rerender = (next) => act(() => { render(<PageGrid {...props} {...next} />, container); });
    return { entries, plan, plans, announce, onRemoveFile, gridRef, rerender };
  }

  const cards = () => Array.from(container.querySelectorAll('[data-key]'));
  const captions = () => Array.from(container.querySelectorAll('[data-caption-for]'));
  const cellTagName = (card) => card.querySelector('[data-file-name]');

  it('renders one card per plan entry in order, in one continuous grid with no row-break items', () => {
    mount();
    expect(cards().map((card) => card.dataset.key)).toEqual(['1:0', '1:1', '2:0', '2:1']);
    // Two two-page files: each run is 1 to 3 pages, so item 1 says tag only,
    // no caption row and nothing that would force a row break.
    expect(captions()).toHaveLength(0);
    expect(container.querySelector('[data-page-grid]').children).toHaveLength(cards().length);
  });

  it('a moved file keeps a neutral placeholder, and only an encrypted or unreadable one shows the lock glyph', () => {
    const entries = [
      { id: 1, file: makeFile('a.pdf'), pageCount: 1, error: 'moved' },
      { id: 2, file: makeFile('b.pdf'), pageCount: 1, error: 'encrypted' },
      { id: 3, file: makeFile('c.pdf'), pageCount: 1, error: 'unreadable' },
    ];
    mount({ entries, plan: [...planForFile(1, 1), ...planForFile(2, 1), ...planForFile(3, 1)] });
    const glyphIn = (key) => container.querySelector(`[data-key="${key}"] .${styles['lock-glyph']}`);
    expect(glyphIn('1:0')).toBeNull();
    expect(glyphIn('2:0')).not.toBeNull();
    expect(glyphIn('3:0')).not.toBeNull();
  });

  // Item 1 (Shlomi's follow-up, 2026-09-13): a run of 1 to 3 pages gets only
  // a small tag in its first cell's reserved strip; a run of 4 or more gets
  // a full-width caption row before it instead, and that cell's own strip
  // stays empty (the caption already said whose pages these are).
  it('tags the first cell of a short run (1 to 3 pages), with no caption row', () => {
    const entries = [
      { id: 1, file: makeFile('short.pdf'), pageCount: 2, error: null },
      { id: 2, file: makeFile('other.pdf'), pageCount: 1, error: null },
    ];
    const plan = [...planForFile(1, 2), ...planForFile(2, 1)];
    mount({ entries, plan });
    expect(captions()).toHaveLength(0);
    const [first, second, third] = cards();
    expect(cellTagName(first).textContent).toBe('short'); // the tag drops the extension (FileName, wave 5)
    // Every other cell's strip is empty, first-of-run or not.
    expect(cellTagName(second)).toBeNull();
    expect(cellTagName(third).textContent).toBe('other');
  });

  it('gives a run of four or more pages a full-width caption row, and no tag in its first cell', () => {
    const entries = [
      { id: 1, file: makeFile('a.pdf'), pageCount: 4, error: null },
      { id: 2, file: makeFile('b.pdf'), pageCount: 1, error: null },
    ];
    const plan = [...planForFile(1, 4), ...planForFile(2, 1)];
    mount({ entries, plan });
    expect(captions()).toHaveLength(1);
    expect(captions()[0].textContent).toContain('a.pdf');
    expect(captions()[0].textContent).toContain('pages 1 to 4');
    expect(captions()[0].getAttribute('data-caption-for')).toBe('1');
    // The 4-page run's own first cell carries no tag - the caption already
    // named the file; the 1-page run right after it does get one.
    const cards2 = cards();
    expect(cellTagName(cards2[0])).toBeNull();
    expect(cellTagName(cards2[4]).textContent).toBe('b');
  });

  it('hides captions and tags once the plan is no longer grouped, showing the per-page tag dot instead', () => {
    const plan = [planForFile(1, 2)[0], planForFile(2, 2)[0], planForFile(1, 2)[1], planForFile(2, 2)[1]];
    mount({ plan, grouped: false });
    expect(captions()).toHaveLength(0);
    expect(container.querySelectorAll('[data-file-name]')).toHaveLength(0);
    const grid = container.querySelector('[data-page-grid]');
    expect(grid.hasAttribute('data-grouped')).toBe(false);
  });

  // Shlomi's reduction (wave 2): captions are labels now, no actions -
  // "rotate all" is gone and "remove" lives only in the rail row, so the
  // caption itself carries no buttons at all.
  it('without labelSources there is no caption, tag, band or grouping, even for a long run', () => {
    const entries = [{ id: 1, file: makeFile('a.pdf'), pageCount: 6, error: null }];
    mount({ entries, plan: planForFile(1, 6), props: { labelSources: false } });
    expect(container.querySelector('[data-caption-for]')).toBeNull();
    expect(container.querySelector('[data-band]')).toBeNull();
    expect(container.querySelector('[data-file-name], [aria-hidden="true"][style]')).toBeNull();
    expect(container.querySelector('[data-page-grid]').hasAttribute('data-grouped')).toBe(false);
    expect(cards()).toHaveLength(6);
  });

  it('exposes the stable hooks Merge styles through', () => {
    mount();
    expect(container.querySelector('ul[data-page-grid]')).not.toBeNull();
    expect(container.querySelectorAll('[data-thumb-box]')).toHaveLength(4);
    expect(container.querySelectorAll('[data-page-number]')).toHaveLength(4);
    expect(container.querySelectorAll('[data-band]')).toHaveLength(4);
  });

  it('a caption carries no interactive controls, only the label', () => {
    const entries = [{ id: 1, file: makeFile('a.pdf'), pageCount: 4, error: null }];
    mount({ entries, plan: planForFile(1, 4) });
    expect(container.querySelectorAll('[data-caption-for] button')).toHaveLength(0);
  });

  it('renders thumbnails only for cards near the viewport, one pdf.js document per file, and releases a removed file', async () => {
    const { rerender, entries } = mount();
    // Each file opens once up front, to read its page sizes; no page renders until it nears the viewport.
    await waitFor(() => container.querySelector('[data-fit-settled]') != null);
    expect(thumbnailsLib.openThumbnailSource).toHaveBeenCalledTimes(2);
    expect(container.querySelectorAll('[data-thumb-box] img')).toHaveLength(0);

    await act(async () => { observers.at(-1).intersect(['1:1', '2:0']); });
    await waitFor(() => container.querySelectorAll('[data-thumb-box] img').length === 2);
    expect(thumbnailsLib.openThumbnailSource).toHaveBeenCalledTimes(2);
    const imgs = Array.from(container.querySelectorAll('[data-thumb-box] img')).map((img) => img.getAttribute('src'));
    // Page 2 of a.pdf and page 1 of b.pdf, painted at 96px wide in their own proportions.
    expect(imgs.map(imageSize)).toEqual(['96x143', '96x137']);
    expect(Array.from(container.querySelectorAll('[data-thumb-box] img')).every((img) => img.draggable === false)).toBe(true);

    // Removing file 1 cancels its renders and destroys its document.
    rerender({ sources: [entries[1]], plan: planForFile(2, 2) });
    const opened = vi.mocked(thumbnailsLib.openThumbnailSource);
    const sourceOf = (name) => opened.mock.results[opened.mock.calls.findIndex(([file]) => file.name === name)].value;
    const [sourceA, sourceB] = [await sourceOf('a.pdf'), await sourceOf('b.pdf')];
    await waitFor(() => openedTasks().filter((task) => task.destroyed).length === 1);
    // a.pdf's real document is gone, b.pdf's still renders.
    await expect(sourceA.render(0)).rejects.toThrow('after destroy');
    expect(imageSize(await sourceB.render(0))).toBe('150x214');
    expect(cards().map((card) => card.dataset.key)).toEqual(['2:0', '2:1']);
  });

  it('does not report a thumbnail render it cancelled itself when its file is removed mid-render', async () => {
    const { rerender, entries } = mount();
    await waitFor(() => container.querySelector('[data-fit-settled]') != null);
    // The render starts for real; the file goes before pdf.js has painted the page, so the render is cancelled the way pdf.js cancels one.
    await act(async () => { observers.at(-1).intersect(['1:0']); });
    rerender({ sources: [entries[1]], plan: planForFile(2, 2) });
    await act(async () => { await drainPromises(); });
    expect(vi.mocked(reportError).mock.calls.filter(([, , step]) => step === 'render_thumbnail')).toEqual([]);
  });

  it('still reports a thumbnail render that fails on its own', async () => {
    // The file has one page, the plan two: pdf.js itself refuses the second page.
    const entries = [{ id: 1, file: makeFile('one-page.pdf'), pageCount: 2, error: null }];
    const { openThumbnailSource: realOpen } = await vi.importActual<typeof import('#lib/pdf/thumbnails.js')>('#lib/pdf/thumbnails.js');
    const settled = Promise.withResolvers<void>();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a failed thumbnail leaves only its placeholder, so the moment to wait on is the real render settling: the real source, run through, with a hook on its render promise (registered before the grid awaits it, so the grid's catch has not run yet).
    vi.mocked(thumbnailsLib.openThumbnailSource).mockImplementation(async (...args) => {
      const source = await realOpen(...args);
      return {
        ...source,
        render: (...renderArgs) => {
          const rendering = source.render(...renderArgs);
          rendering.then(() => settled.resolve(), () => settled.resolve());
          return rendering;
        },
      };
    });
    try {
      mount({ entries, plan: planForFile(1, 2) });
      await waitFor(() => container.querySelector('[data-fit-settled]') != null);
      await act(async () => { observers.at(-1).intersect(['1:1']); });
      await settled.promise;
      await act(async () => { await drainPromises(); });
    } finally {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a failed thumbnail leaves only its placeholder, so the moment to wait on is the real render settling: the real source, run through, with a hook on its render promise (registered before the grid awaits it, so the grid's catch has not run yet).
      vi.mocked(thumbnailsLib.openThumbnailSource).mockImplementation(realOpen);
    }
    expect(vi.mocked(reportError).mock.calls.filter(([, , step]) => step === 'render_thumbnail').map(([area, error]) => [area, error.name, error.cause?.message])).toEqual([['pdf_render', 'MergeDrawThumbnailFailed', 'Invalid page request.']]);
  });

  it('redraws the list a few times, not once a file, while the page sizes of many files arrive (PDK-292)', async () => {
    const ids = Array.from({ length: 12 }, (_, i) => i + 1);
    let redraws = 0;
    mount({
      entries: ids.map((id) => ({ id, file: new File([pdfBytes.get('one-page.pdf')], `${id}`, { type: 'application/pdf' }), pageCount: 1, error: null })),
      plan: ids.flatMap((id) => planForFile(id, 1)),
      props: {
        // Each read ends in a turn of its own, as files of different sizes do.
        readBytes: async (file) => {
          for (let i = 0; i < Number(file.name) * 100; i += 1) await new Promise((resolve) => { setImmediate(resolve); });
          return file.arrayBuffer();
        },
        // Asked for every cell in every redraw, so the first cell's calls are the redraws.
        cellAction: (entry) => { if (entry.key === '1:0') redraws += 1; return null; },
      },
    });
    await waitFor(() => container.querySelector('[data-fit-settled]') != null);
    expect(redraws).toBeLessThan(6);
  });

  it('reports the rendered count to the parent as thumbnails arrive', async () => {
    const counts = [];
    mount({ props: { onRenderedCountChange: (count) => counts.push(count) } });
    await waitFor(() => container.querySelector('[data-fit-settled]') != null);
    await act(async () => { observers.at(-1).intersect(['1:0', '1:1']); });
    await waitFor(() => container.querySelectorAll('[data-thumb-box] img').length === 2);
    // Pages drawn together are counted together, so 1 may be skipped, never 0 or 2.
    expect([counts[0], counts.at(-1)]).toEqual([0, 2]);
    expect(counts).toEqual([...counts].sort());
  });

  it('rescans when the document becomes visible and renders a cell now in view', async () => {
    let inView = null;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout, so each cell gets a rect on or far below the screen
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
      const top = this.dataset.key === inView ? 0 : 5000;
      return { left: 0, right: 72, width: 72, top, bottom: top + 96, height: 96 };
    });
    mount();
    await waitFor(() => container.querySelector('[data-fit-settled]') != null);
    expect(container.querySelectorAll('[data-thumb-box] img')).toHaveLength(0);

    inView = '1:1';
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => cards()[1].querySelector('img') !== null);
    expect(container.querySelectorAll('[data-thumb-box] img')).toHaveLength(1);
  });

  // DEBT-65: the span comes from the PDF's own page sizes, so a landscape page is two cells wide
  // before any thumbnail renders and nothing refits when one arrives.
  it('lays a landscape page out from the page size, before its thumbnail renders', async () => {
    wide = true;
    mount();
    await waitFor(() => cards()[0].style.gridColumn === 'span 2');
    expect(container.querySelectorAll('[data-thumb-box] img')).toHaveLength(0);
    expect(cards()[0].style.getPropertyValue('--cell-w')).toBe('144px');
    expect(cards()[1].style.gridColumn).not.toBe('span 2');
  });

  it('holds the grid back while a file is still being read, then shows it once the sizes are in', async () => {
    wide = true;
    const entries = [{ id: 1, file: makeFile('a.pdf'), pageCount: null, error: null }];
    vi.useFakeTimers();
    let rerender;
    try {
      ({ rerender } = mount({ entries, plan: planForFile(1, 2) }));
      // Just short of the product's patience timer (FIT_PATIENCE_MS, 3000 in PageGrid.tsx).
      await vi.advanceTimersByTimeAsync(2999);
      expect(container.querySelector('[data-fit-settled]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }

    rerender({ sources: [{ ...entries[0], pageCount: 2 }], plan: planForFile(1, 2) });
    await waitFor(() => container.querySelector('[data-fit-settled]') != null);
  });

  // Review P1/D2: a landscape cell used to swap the portrait box's own
  // width and height wholesale, which shrank the cell into the portrait
  // box's (shorter) width and broke row alignment with its neighbours. Every
  // cell now keeps the SAME fixed height, and a landscape page takes a
  // landscape WIDTH for that height instead.
  it('gives a landscape page a fixed cell height and a width scaled to its aspect', async () => {
    // The first file's second page cannot be read, so the file reports no page sizes (as a slow read would
    // before the grid's patience runs out) and the grid falls back to the thumbnail's own size.
    const entries = [
      { id: 1, file: makeFile('broken-second.pdf'), pageCount: 2, error: null },
      { id: 2, file: makeFile('b.pdf'), pageCount: 2, error: null },
    ];
    mount({ entries, plan: [...planForFile(1, 2), ...planForFile(2, 2)] });
    await waitFor(() => container.querySelector('[data-fit-settled]') != null);
    await act(async () => { observers.at(-1).intersect(['1:0']); });
    await waitFor(() => container.querySelectorAll('[data-thumb-box] img').length === 1);
    const img = container.querySelector('[data-thumb-box] img');
    // A landscape source image, 1.5:1.
    Object.defineProperty(img, 'naturalWidth', { value: 300, configurable: true });
    Object.defineProperty(img, 'naturalHeight', { value: 200, configurable: true });
    await act(async () => { img.dispatchEvent(new Event('load')); });

    const page = cards()[0];
    // The screen is a phone (beforeEach), so
    // baseCellSize() takes the phone branch here: a fixed 96px height, and a
    // landscape width of height * aspect (96 * 1.5 = 144) - never the old
    // swapped box, which would have reported a 72px height.
    expect(page.style.getPropertyValue('--cell-h')).toBe('96px');
    expect(page.style.getPropertyValue('--cell-w')).toBe('144px');
    expect(page.style.gridColumn).toBe('span 2');
  });

  // Item 6 (Shlomi's follow-up, 2026-09-13): a `title` attribute alone is
  // not a visible tooltip - each action button carries its own short word in
  // the DOM (CSS shows it on hover/focus; jsdom cannot prove the CSS, only
  // that the text is actually there).
  it('rotate and hide/show each carry a short tooltip word', () => {
    const { rerender } = mount();
    const first = cards()[0];
    const [rotateButton, skipButton] = first.querySelectorAll('button[aria-label], a[aria-label]');
    expect(rotateButton.querySelector('[data-tip]').textContent).toBe('Rotate');
    expect(skipButton.querySelector('[data-tip]').textContent).toBe('Hide');
    expect(skipButton.getAttribute('aria-label')).toBe('Hide page 1 from the merged PDF');

    const plan = [...planForFile(1, 2), ...planForFile(2, 2)];
    plan[0] = { ...plan[0], skipped: true };
    rerender({ plan });
    const [, skipButtonAfter] = cards()[0].querySelectorAll('button[aria-label], a[aria-label]');
    expect(skipButtonAfter.querySelector('[data-tip]').textContent).toBe('Show');
    expect(skipButtonAfter.getAttribute('aria-label')).toBe('Show page 1 in the merged PDF');
  });

  it('rotate and skip commit a new plan once per tap and announce it (MERGE-09)', async () => {
    const { plans, announce } = mount();
    const first = cards()[0];
    await act(async () => first.querySelectorAll('button[aria-label], a[aria-label]')[0].click());
    expect(plans).toHaveLength(1);
    expect(plans[0][0]).toMatchObject({ key: '1:0', rotation: 90 });
    expect(announce).toHaveBeenCalledWith('Page 1 rotated to 90 degrees.');

    await act(async () => first.querySelectorAll('button[aria-label], a[aria-label]')[1].click());
    expect(plans).toHaveLength(2);
    expect(plans[1][0]).toMatchObject({ key: '1:0', skipped: true });
    expect(announce).toHaveBeenLastCalledWith(expect.stringContaining('Page 1 skipped'));
  });

  it('shows a skipped page dimmed with its number struck and the word "skipped", and one tap brings it back', async () => {
    const plan = [...planForFile(1, 2), ...planForFile(2, 2)];
    plan[2] = { ...plan[2], skipped: true };
    const { plans } = mount({ plan });
    const card = cards()[2];
    expect(card.hasAttribute('data-skipped')).toBe(true);
    expect(card.textContent).toContain('skipped');
    // The state line exists for every page, so toggling skipped never changes
    // one card's flex height and shifts its thumbnail above its neighbours.
    expect(cards().every((item) => item.querySelector('[data-page-number] + span'))).toBe(true);
    expect(cards()[0].querySelector('[data-page-number] + span').hasAttribute('data-visible')).toBe(false);
    expect(card.querySelector('[data-page-number] + span').hasAttribute('data-visible')).toBe(true);
    // Shlomi, 2026-12-17: the crossed-out eye the large view shows sits over a
    // hidden page's thumbnail here too, and only there.
    expect(card.querySelector('[data-thumb-box] [data-hidden-mark]')).not.toBeNull();
    expect(cards()[0].querySelector('[data-hidden-mark]')).toBeNull();
    // Numbers are output positions: the skipped page shows the number it
    // would take, and the page after it takes that number for real.
    expect(cards().map((c) => c.querySelector('[data-page-number]').textContent)).toEqual(['1', '2', '3', '3']);
    expect(cards()[3].getAttribute('aria-label')).toBe('Page 3 of 3, from b.pdf');
    await act(async () => card.querySelectorAll('button[aria-label], a[aria-label]')[1].click());
    expect(plans[0][2]).toMatchObject({ key: '2:0', skipped: false });
  });

  // Page numbers are drawn only by PageGrid, from the plan, so one grid mount proves what every
  // tool shows (this replaces the e2e that compared Merge, Edit Pages, Split and PDF to Image).
  // The harness here is stateful: each commit becomes the plan the grid is rendered with next.
  describe('page numbers read as output positions', () => {
    const numbers = () => cards().map((card) => card.querySelector('[data-page-number]').textContent);
    const tenPages = () => {
      const plan = planForFile(1, 10);
      const entries = [{ id: 1, file: makeFile('ten.pdf'), pageCount: 10, error: null }];
      let current = plan;
      const onPlanChange = (update) => { current = update(current); };
      const view = mount({ entries, plan, props: { onPlanChange } });
      const press = async (key, keyName) => {
        const card = cards().find((c) => c.dataset.key === key);
        await act(async () => card.dispatchEvent(new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true })));
        view.rerender({ plan: current });
      };
      return { press, order: () => cards().map((card) => card.dataset.key) };
    };

    it('counts 1 to 10 in plan order', () => {
      tenPages();
      expect(numbers()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    });

    it('after skipping page 2, the skipped page keeps the number it would take and the next page takes it', async () => {
      const { press } = tenPages();
      await press('1:1', 'Delete');
      expect(cards()[1].hasAttribute('data-skipped')).toBe(true);
      expect(numbers()).toEqual(['1', '2', '2', '3', '4', '5', '6', '7', '8', '9']);
    });

    it('after skipping page 2 and moving page 5 to the front, numbers follow the new order, not the source pages', async () => {
      const { press, order } = tenPages();
      await press('1:1', 'Delete');
      for (let step = 0; step < 4; step += 1) await press('1:4', 'ArrowLeft');
      expect(order().slice(0, 5)).toEqual(['1:4', '1:0', '1:1', '1:2', '1:3']);
      expect(numbers()).toEqual(['1', '2', '3', '3', '4', '5', '6', '7', '8', '9']);
    });
  });

  it('keyboard: arrows move across files, R rotates, Delete skips, Enter opens the preview', async () => {
    const { plans } = mount();
    const card = cards()[1];
    card.focus();
    await act(async () => card.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    // Moving page 2 of file 1 past page 1 of file 2 crosses a file boundary.
    const moved = plans[0];
    expect(moved.map((p) => p.key)).toEqual(['1:0', '2:0', '1:1', '2:1']);

    await act(async () => card.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true })));
    expect(plans[1][1]).toMatchObject({ key: '1:1', rotation: 90 });

    await act(async () => card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })));
    expect(plans[2][1]).toMatchObject({ key: '1:1', skipped: true });

    await act(async () => { card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    await waitFor(() => container.querySelector('dialog') !== null);
    const dialog = container.querySelector('dialog');
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain('Page 2 of 4');
  });

  it('the card\'s shortcuts apply to the card only: Enter on Rotate rotates once and a key on a cluster control is not the card\'s', async () => {
    const { plans } = mount();
    const card = cards()[0];
    const rotate = card.querySelectorAll('button[aria-label], a[aria-label]')[0];
    rotate.focus();
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    await act(async () => rotate.dispatchEvent(enter));
    expect(enter.defaultPrevented).toBe(false);
    for (const key of ['r', 'Delete', 'ArrowRight']) {
      await act(async () => rotate.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
    }
    expect(plans).toEqual([]);
    await act(async () => rotate.click());
    expect(plans).toHaveLength(1);
    expect(plans[0][0]).toMatchObject({ key: '1:0', rotation: 90 });
    await act(async () => { await drainPromises(); });
    expect(container.querySelector('dialog')).toBeNull();
  });

  // Review P2: the dialog used to count the raw plan (previewIndex + 1 of
  // plan.length), disagreeing with the heading's "N pages · 1 skipped" and
  // every cell's own aria-label, both of which count OUTPUT pages. The
  // title now uses the same counter. A skipped page's preview no longer
  // marks itself in the title (five quiet words in the header were easy to
  // miss); it gets a banner above the dimmed page and a restore link below
  // instead - see the dedicated banner test.
  it('the preview dialog title counts output pages like the heading, and marks a skipped page', async () => {
    const plan = [...planForFile(1, 2), ...planForFile(2, 2)];
    plan[2] = { ...plan[2], skipped: true };
    mount({ plan });

    // The skipped page (index 2) previews as the position it would take
    // (3 of 3 output pages), with the exclusion banner - same numbers its
    // own cell already shows (the prior test: struck "3").
    await act(async () => { cards()[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    await waitFor(() => container.querySelector('dialog') !== null);
    let dialog = container.querySelector('dialog');
    expect(dialog.textContent).toContain('Page 3 of 3');
    expect(Array.from(dialog.querySelectorAll('button')).some((b) => b.textContent === 'Show')).toBe(true);
    expect(dialog.textContent.toLowerCase()).not.toContain('excluded from the merged file');
    const prevButton = () => Array.from(dialog.querySelectorAll('button')).find((b) => b.getAttribute('aria-label') === 'Previous page');
    const nextButton = () => Array.from(dialog.querySelectorAll('button')).find((b) => b.getAttribute('aria-label') === 'Next page');
    // Not the first or last entry in the raw plan, so neither nav button
    // disables even though its shown position (3) equals the output total.
    expect(prevButton().disabled).toBe(false);
    expect(nextButton().disabled).toBe(false);

    // The real page right behind it (index 3, the plan's last entry) also
    // reads "3 of 3", with no exclusion banner, and Next is disabled there.
    await act(async () => { nextButton().click(); });
    dialog = container.querySelector('dialog');
    expect(dialog.textContent).toContain('Page 3 of 3');
    expect(Array.from(dialog.querySelectorAll('button')).some((b) => b.textContent === 'Hide')).toBe(true);
    expect(nextButton().disabled).toBe(true);
    expect(prevButton().disabled).toBe(false);

    // Stepping back to the very first entry disables Previous.
    await act(async () => { prevButton().click(); });
    await act(async () => { prevButton().click(); });
    await act(async () => { prevButton().click(); });
    dialog = container.querySelector('dialog');
    expect(dialog.textContent).toContain('Page 1 of 3');
    expect(prevButton().disabled).toBe(true);
  });

  it('the preview dialog\'s eye button brings a skipped page back in one click, same as the strip button', async () => {
    const plan = [...planForFile(1, 2), ...planForFile(2, 2)];
    plan[2] = { ...plan[2], skipped: true };
    const { plans, announce } = mount({ plan });

    await act(async () => { cards()[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    await waitFor(() => container.querySelector('dialog') !== null);
    const dialog = container.querySelector('dialog');
    const restoreButton = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Show');
    expect(restoreButton).toBeTruthy();

    await act(async () => restoreButton.click());
    expect(plans).toHaveLength(1);
    expect(plans[0][2]).toMatchObject({ key: '2:0', skipped: false });
    expect(announce).toHaveBeenLastCalledWith(expect.stringContaining('Page 3 included again'));
  });

  // PDK-211: the file is read for the grid, and never again for a page opened large.
  describe('a page opened large', () => {
    const openLarge = async (index) => {
      await act(async () => { cards()[index].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
      await waitFor(() => container.querySelector('dialog img, dialog [role="alert"]') !== null);
      return container.querySelector('dialog img')?.getAttribute('src') ?? null;
    };
    const lost = (file) => Object.assign(file, { arrayBuffer: async () => { throw new DOMException('gone', 'NotReadableError'); } });
    const oneFile = (file) => ({ entries: [{ id: 1, file, pageCount: 2, error: null }], plan: planForFile(1, 2) });

    it('is drawn from the document the grid has open, though the file has since gone from the disk', async () => {
      const file = makeFile('a.pdf');
      mount(oneFile(file));
      await waitFor(() => container.querySelector('[data-fit-settled]') != null);
      lost(file);
      expect(await openLarge(1)).toMatch(/^data:image\/jpeg/);
      expect(thumbnailsLib.openThumbnailSource).toHaveBeenCalledTimes(1);
    });

    it('comes from the bytes the tool holds when it passes them, and leaves those bytes whole', async () => {
      const held = pdfBytes.get('a.pdf').slice().buffer;
      const size = held.byteLength;
      const readBytes = async () => held;
      mount({ ...oneFile(lost(makeFile('a.pdf'))), props: { readBytes } });
      expect(await openLarge(0)).toMatch(/^data:image\/jpeg/);
      expect(held.byteLength).toBe(size);
    });

    it('opens the file once more when the grid could not', async () => {
      const file = makeFile('a.pdf');
      const bytes = await file.arrayBuffer();
      lost(file);
      mount(oneFile(file));
      await waitFor(() => container.querySelector('[data-fit-settled]') != null);
      Object.assign(file, { arrayBuffer: async () => bytes.slice(0) });
      expect(await openLarge(0)).toMatch(/^data:image\/jpeg/);
    });

    it('is not opened again for a person who left while the file was still opening', async () => {
      const reading = Promise.withResolvers();
      mount(oneFile(Object.assign(makeFile('a.pdf'), { arrayBuffer: () => reading.promise })));
      await act(async () => { cards()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
      await waitFor(() => container.querySelector('dialog') !== null);
      act(() => render(null, container));
      container.remove();
      container = null;
      reading.reject(new DOMException('gone', 'NotReadableError'));
      await drainPromises();
      expect(thumbnailsLib.openThumbnailSource).toHaveBeenCalledTimes(1);
    });

    it('says so when the file cannot be read at all', async () => {
      mount(oneFile(lost(makeFile('a.pdf'))));
      expect(await openLarge(0)).toBeNull();
      expect(container.querySelector('dialog [role="alert"]').textContent).toBe('This page could not be shown.');
    });
  });

  it('the preview dialog rotates the previewed page left and right', async () => {
    const plan = planForFile(1, 2);
    const { plans } = mount({ plan });
    await act(async () => { cards()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    await waitFor(() => container.querySelector('dialog') !== null);
    const dialog = container.querySelector('dialog');
    const byText = (text: string) => Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === text);
    await act(async () => byText('Rotate left').click());
    expect(plans[0][0]).toMatchObject({ key: '1:0', rotation: 270 });
    await act(async () => byText('Rotate right').click());
    expect(plans[1][0]).toMatchObject({ key: '1:0', rotation: 90 });
  });

  it('commits the drop once through SortableJS onEnd', () => {
    const createSpy = vi.spyOn(Sortable, 'create');
    const { plans, gridRef } = mount();
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(createSpy.mock.calls[0][0]).toBe(gridRef.current);
    const options = createSpy.mock.calls[0][1];
    expect(options.forceFallback).toBe(true);
    expect(options.fallbackTolerance).toBe(4);
    options.onStart();
    expect(document.documentElement.hasAttribute('data-page-dragging')).toBe(true);
    options.onEnd({ oldIndex: 0, newIndex: 3 });
    expect(document.documentElement.hasAttribute('data-page-dragging')).toBe(false);
    expect(plans).toHaveLength(1);
    expect(plans[0].map((p) => p.key)).toEqual(['1:1', '2:0', '2:1', '1:0']);
    options.onEnd({ oldIndex: 2, newIndex: 2 });
    expect(plans).toHaveLength(1);
  });

  it('focus returns to a keyboard-moved card, but never yanks it back from a field outside the grid', async () => {
    const { rerender, plan } = mount();
    const field = document.createElement('input');
    document.body.appendChild(field);
    try {
      const card = cards()[1];
      card.focus();
      await act(async () => card.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
      cards()[1].blur();
      const moved = [plan[0], plan[2], plan[1], plan[3]];
      rerender({ plan: moved });
      expect(document.activeElement).toBe(container.querySelector('[data-key="1:1"]'));
      // The restore was used up: a later plan change leaves a field's focus alone.
      field.focus();
      rerender({ plan: [...moved].reverse() });
      expect(document.activeElement).toBe(field);
      // And a plain focus on a cell (no keyboard move) is not remembered either.
      cards()[0].focus();
      field.focus();
      rerender({ plan });
      expect(document.activeElement).toBe(field);
    } finally {
      field.remove();
    }
  });

  it('carries data-reorderable only when tiles can be dragged', () => {
    mount();
    expect(container.querySelector('[data-page-grid]').hasAttribute('data-reorderable')).toBe(true);
    act(() => render(null, container));
    mount({ props: { reorderable: false } });
    expect(container.querySelector('[data-page-grid]').hasAttribute('data-reorderable')).toBe(false);
  });

  it('reorderable={false}: no Sortable, no move keys, but rotate and skip keys still work', async () => {
    const createSpy = vi.spyOn(Sortable, 'create');
    const { plans, announce } = mount({ props: { reorderable: false } });
    expect(createSpy).not.toHaveBeenCalled();
    const card = cards()[1];
    card.focus();
    await act(async () => card.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    await act(async () => card.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })));
    expect(plans).toEqual([]);
    expect(announce).not.toHaveBeenCalled();
    await act(async () => card.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true })));
    expect(plans[0][1]).toMatchObject({ key: '1:1', rotation: 90 });
    await act(async () => card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })));
    expect(plans[1][1]).toMatchObject({ key: '1:1', skipped: true });
  });

  it('reports the first keyboard (not pointer) focus of a page cell, once', () => {
    const onFirstKeyboardFocus = vi.fn();
    mount({ props: { onFirstKeyboardFocus } });
    const [first, second] = cards();

    // A pointer-driven focus (mousedown then focus, as a real click does)
    // must not count.
    document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    first.focus();
    expect(onFirstKeyboardFocus).not.toHaveBeenCalled();

    // A keyboard-driven focus (Tab: a keydown, then focus lands) counts,
    // and only the first one fires anything the parent need act on.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    second.focus();
    expect(onFirstKeyboardFocus).toHaveBeenCalledTimes(1);
  });

  // GRID-11 (Shlomi, 2026-12-17), like a photo library: a tap opens the page
  // large, a touch held still for LONG_PRESS_MS shows that page's Rotate and
  // Hide, and a hold that moves is Sortable's drag.
  const pointer = (type, target, { pointerType = 'touch', x = 10, y = 10 } = {}) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    target.dispatchEvent(event);
  };
  const hold = async (card) => {
    pointer('pointerdown', card);
    await act(async () => { await vi.advanceTimersByTimeAsync(LONG_PRESS_MS); });
  };

  it('a tap on a page opens it large, and shows no buttons', async () => {
    mount();
    const [, second] = cards();
    await act(async () => second.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await waitFor(() => container.querySelector('dialog') !== null);
    expect(container.querySelector('dialog').textContent).toContain('Page 2 of 4');
    expect(second.hasAttribute('data-selected')).toBe(false);
  });

  describe('long press', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
    afterEach(() => { vi.useRealTimers(); });

    it("a touch held still shows that page's Rotate and Hide, and lifting the finger does not open it", async () => {
      mount();
      const [first] = cards();
      await hold(first);
      expect(first.hasAttribute('data-selected')).toBe(true);
      pointer('pointerup', first);
      await act(async () => first.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      await act(async () => { await drainPromises(); });
      expect(container.querySelector('dialog')).toBeNull();
      expect(first.hasAttribute('data-selected')).toBe(true);
    });

    // Shlomi, 2026-12-17: a finger that misses Rotate or Hide lands on the page,
    // and opening it large there was a surprise. While buttons are showing, the
    // next tap on any page only puts them away; the tap after that opens.
    it('while buttons are showing, a tap that misses them puts them away and opens nothing', async () => {
      mount();
      const [first, second] = cards();
      await hold(first);
      pointer('pointerup', first);
      await act(async () => first.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      expect(first.hasAttribute('data-selected')).toBe(true);

      pointer('pointerdown', first);
      pointer('pointerup', first);
      await act(async () => first.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      await act(async () => { await drainPromises(); });
      expect(first.hasAttribute('data-selected')).toBe(false);
      expect(container.querySelector('dialog')).toBeNull();

      await hold(first);
      pointer('pointerup', first);
      await act(async () => first.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      pointer('pointerdown', second);
      pointer('pointerup', second);
      await act(async () => second.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      await act(async () => { await drainPromises(); });
      expect(first.hasAttribute('data-selected')).toBe(false);
      expect(container.querySelector('dialog')).toBeNull();

      await act(async () => second.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      await act(async () => { await drainPromises(); });
      expect(container.querySelector('dialog')).not.toBeNull();
    });

    it('a long press on another page moves the buttons to it', async () => {
      mount();
      const [first, second] = cards();
      await hold(first);
      pointer('pointerup', first);
      await hold(second);
      expect(first.hasAttribute('data-selected')).toBe(false);
      expect(second.hasAttribute('data-selected')).toBe(true);
    });

    it('a finger lifted before the hold ends is a tap: no buttons, the page opens', async () => {
      mount();
      const [first] = cards();
      pointer('pointerdown', first);
      await act(async () => { await vi.advanceTimersByTimeAsync(LONG_PRESS_MS - 100); });
      pointer('pointerup', first);
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(first.hasAttribute('data-selected')).toBe(false);
      await act(async () => first.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      await act(async () => { await drainPromises(); });
      expect(container.querySelector('dialog')).not.toBeNull();
    });

    it('a finger that moves during the hold is a drag or a scroll, not a long press', async () => {
      mount();
      const [first] = cards();
      pointer('pointerdown', first);
      pointer('pointermove', first, { x: 30, y: 10 });
      await act(async () => { await vi.advanceTimersByTimeAsync(LONG_PRESS_MS); });
      expect(first.hasAttribute('data-selected')).toBe(false);
    });

    it('a mouse held still counts too: a phone-width window has no hover to show the buttons', async () => {
      mount();
      const [first] = cards();
      pointer('pointerdown', first, { pointerType: 'mouse' });
      await act(async () => { await vi.advanceTimersByTimeAsync(LONG_PRESS_MS); });
      expect(first.hasAttribute('data-selected')).toBe(true);
    });

    it('at desktop width a mouse held down is a slow click, not a long press: hover shows the buttons there', async () => {
      setScreen({ width: 1280, height: 800 });
      mount();
      const [first] = cards();
      pointer('pointerdown', first, { pointerType: 'mouse' });
      await act(async () => { await vi.advanceTimersByTimeAsync(LONG_PRESS_MS); });
      expect(first.hasAttribute('data-selected')).toBe(false);
    });

    it("a tap on one of the shown buttons is that button's, and keeps the buttons", async () => {
      const { plans } = mount();
      const [first] = cards();
      await hold(first);
      pointer('pointerup', first);
      await act(async () => first.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      await act(async () => first.querySelectorAll('button[aria-label]')[0].click());
      expect(plans).toHaveLength(1);
      expect(first.hasAttribute('data-selected')).toBe(true);
      await act(async () => { await drainPromises(); });
      expect(container.querySelector('dialog')).toBeNull();
    });

    it('the click of the finger lifting never presses a button that appeared under it', async () => {
      const { plans } = mount();
      const [first] = cards();
      await hold(first);
      pointer('pointerup', first);
      const rotate = first.querySelectorAll('button[aria-label]')[0];
      await act(async () => rotate.click());
      expect(plans).toHaveLength(0);
      // The next, deliberate tap on it is the button's.
      pointer('pointerdown', rotate);
      pointer('pointerup', rotate);
      await act(async () => rotate.click());
      expect(plans).toHaveLength(1);
    });

    it('a pointerdown outside the grid hides the buttons', async () => {
      mount();
      const [first] = cards();
      await hold(first);
      expect(first.hasAttribute('data-selected')).toBe(true);
      await act(async () => document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })));
      expect(first.hasAttribute('data-selected')).toBe(false);
    });
  });

  it('a page has Rotate and Hide, and no Open button: the page itself opens', () => {
    mount();
    const labels = [...cards()[0].querySelectorAll('button[aria-label]')].map((b) => b.getAttribute('aria-label'));
    expect(labels).toHaveLength(2);
    expect(labels.some((label) => /larger/i.test(label))).toBe(false);
  });

  describe('cellAction', () => {
    const action = (entry) => ((entry.fileId === 1 && entry.pageIndex === 0) ? { href: 'blob:one', download: 'a-1.png', label: 'Save page 1 as an image', tip: 'Save' } : null);
    const saveLinks = (card) => card.querySelectorAll('a[download]');

    it('adds a download link as the third control for a cell the callback answers, and nothing for null', () => {
      mount({ props: { cellAction: action } });
      const [first, second] = cards();
      expect(first.querySelectorAll('button')).toHaveLength(2);
      const link = saveLinks(first)[0];
      expect(link.getAttribute('href')).toBe('blob:one');
      expect(link.getAttribute('download')).toBe('a-1.png');
      expect(link.getAttribute('aria-label')).toBe('Save page 1 as an image');
      expect(link.classList.contains(cellActionStyles.action)).toBe(true);
      expect(link.querySelector('[data-tip]').textContent).toBe('Save');
      expect([...first.querySelectorAll('button[aria-label], a[aria-label]')].at(-1)).toBe(link);
      expect(saveLinks(second)).toHaveLength(0);
      expect(second.querySelectorAll('button')).toHaveLength(2);
    });

    it('renders exactly two controls without the prop', () => {
      mount();
      expect(container.querySelectorAll('a[download]')).toHaveLength(0);
      expect(cards()[0].querySelectorAll('button[aria-label], a[aria-label]')).toHaveLength(2);
    });

    it('Enter on the focused link is the link\'s own: no preview, not prevented', async () => {
      mount({ props: { cellAction: action } });
      const link = saveLinks(cards()[0])[0];
      link.focus();
      const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      await act(async () => link.dispatchEvent(enter));
      expect(enter.defaultPrevented).toBe(false);
      await act(async () => { await drainPromises(); });
      expect(container.querySelector('dialog')).toBeNull();
    });

    it('a click on it calls onActivate, keeps the browser download, and does not select the cell', async () => {
      const onActivate = vi.fn();
      mount({ props: { cellAction: (entry) => ((entry.fileId === 1 && entry.pageIndex === 0) ? { href: 'blob:one', download: 'a-1.png', label: 'Save', tip: 'Save', onActivate } : null) } });
      const [first] = cards();
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      await act(async () => saveLinks(first)[0].dispatchEvent(click));
      expect(onActivate).toHaveBeenCalledTimes(1);
      expect(click.defaultPrevented).toBe(false);
      expect(first.hasAttribute('data-selected')).toBe(false);
    });
  });

  describe('cluster edge', () => {
    const rect = (left, width) => ({ left, right: left + width, width, top: 0, bottom: 100, height: 100 });
    const grid = rect(0, 300);

    it('cellEdge: the first and last cell of a row align to that edge, cells between stay centred', () => {
      expect(cellEdge(rect(0, 72), grid)).toBe('start');
      expect(cellEdge(rect(75, 72), grid)).toBeNull();
      expect(cellEdge(rect(150, 72), grid)).toBeNull();
      expect(cellEdge(rect(228, 72), grid)).toBe('end');
      // A row that does not fill the grid: its last cell is not at the edge.
      expect(cellEdge(rect(75, 72), grid)).toBeNull();
    });

    it('cellEdge mirrors in a right-to-left grid, and a lone full-width cell takes start', () => {
      expect(cellEdge(rect(0, 72), grid, true)).toBe('end');
      expect(cellEdge(rect(228, 72), grid, true)).toBe('start');
      expect(cellEdge(rect(0, 300), grid)).toBe('start');
    });

    it('marks each rendered cell from its place in the grid', () => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout, so each cell gets the rect a grid would give it
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
        if (this.hasAttribute('data-page-grid')) return grid;
        const index = Array.from(this.parentElement.children).indexOf(this);
        return rect(index * 76, 72);
      });
      mount();
      expect(cards().map((card) => card.getAttribute('data-edge'))).toEqual(['start', null, null, 'end']);
    });
  });
});
