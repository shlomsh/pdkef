import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workspaceStyles from '#editor-ui/Workspace.module.css';
import toolbarStyles from '#editor-ui/SignToolbar.module.css';
import HighlightWorkspace from './HighlightWorkspace.tsx';
import styles from './HighlightWorkspace.module.css';
import { englishHighlightMessages as t } from '../messages.ts';
import { useHighlightComments } from '../hooks/useHighlightComments.ts';
import { useHighlightShare } from '../hooks/useHighlightShare.ts';
import { usePdfShare } from '#lib/output/usePdfShare.js';
import type { CommentElement, EditorElement, HighlightElement } from '#editor/model/editorModel.ts';
import { DEFAULT_MARKER } from '../lib/marker/markerState.ts';
import { NOTES_W } from '../lib/zoom/fit.ts';

// Spy-through: the real print hook runs and mounts the real sheets; the spy shows which notes choice reached them.
vi.mock('./PrintSheets.tsx', { spy: true });
import PrintSheets from './PrintSheets.tsx';
import { setScreen } from '../../../test/support/screen.ts';
const printedWith = () => vi.mocked(PrintSheets).mock.calls.at(-1)?.[0].notes;

type WorkspaceProps = Parameters<typeof HighlightWorkspace>[0];

/** The workspace with the comments view and the share PdfHighlightTool gives it, over the marks the test supplies. `makeFile` builds what is shared. */
function Harness({ makeFile = async () => pdf(), ...props }: Omit<WorkspaceProps, 'comments' | 'dispatch'> & { makeFile?: () => Promise<Blob | null> }) {
  const { marks } = props;
  const comments = useHighlightComments({ state: marks.state, dispatch: marks.dispatch, logAction: marks.logAction, announce: () => {} });
  const share = usePdfShare();
  const prepareFile = async () => { const made = await makeFile(); return made ? share.prepare(made, 'a.pdf') : false; };
  const shareProps = useHighlightShare({ share, prepareFile, resetKey: 0, setAnnouncement: () => {} });
  return <HighlightWorkspace {...props} shareProps={shareProps} comments={comments} dispatch={marks.dispatch} />;
}

let container: HTMLElement | null = null;
afterEach(() => {
  vi.unstubAllGlobals(); // the ResizeObserver mountNoted installs
  if (container) { act(() => render(null, container!)); container.remove(); container = null; }
});

const pdf = () => new Blob(['%PDF-1.4'], { type: 'application/pdf' });
let redraw: (level: number) => void = () => {};
let redrawFullscreen: (on: boolean) => void = () => {};

function mount(fullscreenAt: { fullscreen: boolean; pseudoFullscreen: boolean; fullscreenSeen?: boolean }, elements: EditorElement[] = [], onToggleFullscreen = vi.fn(), makeFile?: () => Promise<Blob | null>) {
  const zoomAt = (level: number) => ({
    zoom: level, setting: 'width', pages: [], sizes: [], board: { boardWidth: 0, slack: 0 },
    apply: vi.fn(), step: vi.fn(), actual: vi.fn(),
  } as unknown as Parameters<typeof HighlightWorkspace>[0]['zoom']);
  const marks = {
    state: { elements }, marker: DEFAULT_MARKER, rearm: vi.fn(), logAction: vi.fn(),
    dispatch: vi.fn(), undo: vi.fn(), redo: vi.fn(), canUndo: false, canRedo: false,
  } as unknown as Parameters<typeof HighlightWorkspace>[0]['marks'];
  let view = fullscreenAt;
  container = document.createElement('div');
  document.body.appendChild(container);
  const draw = (level: number) => act(() => render(
    <Harness
      pdfDocument={{} as PDFDocumentProxy} numPages={0} pageLimit={1024 ** 3} fileName="a.pdf" zoom={zoomAt(level)} marks={marks} undo={vi.fn()} redo={vi.fn()}
      setAnnouncement={vi.fn()} onDownload={vi.fn()} workspaceRef={{ current: null }} columnRef={{ current: null }}
      onToggleFullscreen={onToggleFullscreen} makeFile={makeFile} {...view}
    />,
    container!,
  ));
  redraw = draw;
  redrawFullscreen = (on) => { view = { ...view, fullscreen: on, pseudoFullscreen: false, ...(on ? { fullscreenSeen: true } : {}) }; draw(1); };
  draw(1);
  return container.querySelector<HTMLElement>('[data-workspace]')!;
}

describe('HighlightWorkspace', () => {
  it('in full screen, a zoom change leaves the capsule as the only place the percent shows', () => {
    mount({ fullscreen: true, pseudoFullscreen: false });
    redraw(2.25);
    const showing = [...container!.querySelectorAll('*')].filter((el) => el.children.length === 0 && /\d+%/.test(el.textContent ?? ''));
    expect(showing).toHaveLength(1);
    expect(showing[0].closest('[role="toolbar"][aria-label="Full screen"]')).not.toBeNull();
  });

  it('is a landmark region named by the file, in the normal view and in full screen (R43)', () => {
    for (const fullscreen of [false, true]) {
      const ws = mount({ fullscreen, pseudoFullscreen: false });
      expect(ws.getAttribute('role')).toBe('region');
      expect(ws.getAttribute('aria-label')).toBe('a.pdf');
      act(() => render(null, container!));
    }
  });

  it('outside full screen shows the editor card with the tile row, and no capsule; full screen still has the capsule', () => {
    mount({ fullscreen: false, pseudoFullscreen: false });
    const bar = container!.querySelector('[data-editor-toolbar][role="toolbar"]')!;
    expect(bar).not.toBeNull();
    expect(bar.closest('[data-shell-controls]')).not.toBeNull();
    const names = [...bar.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(names).toEqual(['Marker', 'Undo', 'Redo', 'Full screen', 'Replace file', 'Print with notes', 'Download']);
    // Full screen is a tile of the row, and the file line no longer carries it.
    expect(container!.querySelector('[data-shell-aside] [data-fullscreen-button]')).toBeNull();
    expect(container!.querySelector('[role="toolbar"][aria-label="Full screen"]')).toBeNull();
    act(() => render(null, container!));
    const full = mount({ fullscreen: true, pseudoFullscreen: false });
    expect(full.querySelector('[role="toolbar"][aria-label="Full screen"]')).not.toBeNull();
    const hiddenBar = container!.querySelector('[data-editor-toolbar]')!;
    expect(hiddenBar.closest('[hidden]')).not.toBeNull();
  });

  it('the Full screen tile turns full screen on, and in full screen it stays mounted but hidden (READ-29)', () => {
    const toggle = vi.fn();
    mount({ fullscreen: false, pseudoFullscreen: false }, [], toggle);
    const tile = container!.querySelector<HTMLButtonElement>('[data-editor-toolbar] > [data-fullscreen-button]')!;
    expect(tile.getAttribute('title')).toBe('Read full screen');
    expect(tile.textContent).toBe('Full screen');
    act(() => tile.click());
    expect(toggle).toHaveBeenCalledTimes(1);
    act(() => render(null, container!));
    mount({ fullscreen: true, pseudoFullscreen: false });
    expect(container!.querySelector('[data-fullscreen-button]')!.closest('[hidden]')).not.toBeNull();
  });

  it('the tile row fades back only after full screen has been on (READ-29)', () => {
    mount({ fullscreen: false, pseudoFullscreen: false });
    const site = () => container!.querySelector('[data-editor-toolbar]')!.closest('[data-fullscreen-site]')!;
    expect(site().hasAttribute('data-fullscreen-returned')).toBe(false);
    redrawFullscreen(true);
    redrawFullscreen(false);
    expect(site().hasAttribute('data-fullscreen-returned')).toBe(true);
  });

  it('outside full screen the toolbar wears the finish Sign and Redact share', () => {
    mount({ fullscreen: false, pseudoFullscreen: false });
    const bar = container!.querySelector('[data-editor-toolbar][role="toolbar"]')!;
    expect(bar.getAttribute('data-finish')).toBe('strip');
    act(() => render(null, container!));
  });

  it('on touch, a file opens armed with the hint in the card\'s identity row, Marker toggles arming, and full screen shows no hint', () => {
    setScreen({ pointer: 'coarse', hover: 'none' });
    mount({ fullscreen: false, pseudoFullscreen: false });
    const marker = () => container!.querySelector<HTMLButtonElement>('[data-editor-toolbar] button[aria-label="Marker"]')!;
    const hint = () => [...container!.querySelectorAll('[data-tool-shell] *')].find((el) => el.children.length === 0 && el.textContent === 'Swipe to highlight');
    expect(hint()).toBeDefined();
    expect(container!.querySelector('[data-pen-hint] [data-marker-dot]')).not.toBeNull();
    act(() => { marker().click(); });
    expect(hint()).toBeUndefined();
    act(() => { marker().click(); });
    expect(hint()).toBeDefined();
    act(() => render(null, container!));
    const full = mount({ fullscreen: true, pseudoFullscreen: false });
    expect(full.querySelector('[role="toolbar"][aria-label="Full screen"] button[aria-label="Marker"][data-armed]')).not.toBeNull();
    expect(full.textContent).not.toContain('Swipe to highlight');
  });

  it('on a fine pointer a file opens armed too, but the touch hint stays away', () => {
    setScreen({ pointer: 'fine', hover: 'hover' });
    mount({ fullscreen: false, pseudoFullscreen: false });
    expect(container!.querySelector('[data-pen-hint]')).toBeNull();
  });

  it('the regular view offers Feedback on the file line, that opens the private form; full screen shows none', () => {
    mount({ fullscreen: false, pseudoFullscreen: false });
    const button = container!.querySelector<HTMLButtonElement>('[data-shell-aside] [data-feedback-button]')!;
    expect(button.getAttribute('aria-label')).toBe('Feedback');
    act(() => button.click());
    expect(document.body.textContent).toContain('tool=highlight-pdf moment=button');
    act(() => render(null, container!));
    mount({ fullscreen: true, pseudoFullscreen: false });
    // In full screen the whole tile row sits in a hidden wrapper, and nothing of it is in the capsule.
    expect([...container!.querySelectorAll('[data-feedback-button]')].filter((b) => !b.closest('[hidden]'))).toEqual([]);
  });

  it('the tools and the file actions carry their words; Undo and Redo are a pair of arrows', () => {
    mount({ fullscreen: false, pseudoFullscreen: false });
    const bar = container!.querySelector<HTMLElement>('[data-editor-toolbar]')!;
    const tiles = [...bar.querySelectorAll<HTMLElement>('button')];
    const arrows = tiles.filter((b) => b.hasAttribute('data-icon-only'));
    expect(arrows.map((b) => b.textContent)).toEqual(['Undo', 'Redo']);
    expect(arrows[0].nextElementSibling).toBe(arrows[1]);
    for (const tile of tiles) expect(tile.querySelector(`.${toolbarStyles.label}`)?.textContent).toBeTruthy();
  });

  it('a labelled button gets no tooltip that repeats its word; Undo and Redo show their keys; Replace keeps the fuller sentence', () => {
    mount({ fullscreen: false, pseudoFullscreen: false });
    const bar = container!.querySelector<HTMLElement>('[data-editor-toolbar]')!;
    const byText = (name: string) => [...bar.querySelectorAll<HTMLElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!;
    for (const name of ['Print with notes', 'Download']) expect(byText(name).hasAttribute('title'), name).toBe(false);
    expect(byText('Replace file').getAttribute('title')).toBe('Replace the current file');
    expect(byText('Undo').getAttribute('title')).toBe('Ctrl+Z');
    expect(byText('Redo').getAttribute('title')).toBe('Ctrl+Shift+Z');
  });

  it('keeps the tool shell mounted in full screen, hidden, so the page does not stay behind its restore veil', () => {
    mount({ fullscreen: true, pseudoFullscreen: false });
    const shell = container!.querySelector('[data-tool-shell]');
    expect(shell).not.toBeNull();
    expect(shell!.closest('[hidden]')).not.toBeNull();
  });

  it('covers the screen when the pseudo full screen stands in for fullscreen, as on an iPhone', () => {
    const ws = mount({ fullscreen: true, pseudoFullscreen: true });
    expect(ws.classList.contains(workspaceStyles['pseudo-fullscreen'])).toBe(true);
    expect(ws.hasAttribute('data-pseudo-fullscreen')).toBe(true);
  });

  it('leaves the page in place in the normal view and in real fullscreen', () => {
    for (const fullscreen of [false, true]) {
      const ws = mount({ fullscreen, pseudoFullscreen: false });
      expect(ws.classList.contains(workspaceStyles['pseudo-fullscreen'])).toBe(false);
      expect(ws.hasAttribute('data-pseudo-fullscreen')).toBe(false);
      act(() => render(null, container!));
    }
  });
});

const mark: HighlightElement = {
  id: 'h1', type: 'highlight', pageIndex: 0, left: 10, top: 20, width: 30, height: 4,
  color: '#FFF34D', bands: [{ left: 0, top: 0, width: 100, height: 100 }],
};
const note: CommentElement = {
  id: 'c1', type: 'comment', pageIndex: 0, left: 10, top: 20, width: 30, height: 4,
  comment: 'Check this', anchor: { kind: 'element', elementId: 'h1' },
};

/** A workspace of the given width with one page and these elements; the zoom is 1 and the page 600 px wide. */
function mountNoted(elements: EditorElement[], workspaceWidth: number, extra: Record<string, unknown> = {}, page?: object, zoomValue = 1, chrome = 1, full = false) {
  const originalRect = HTMLElement.prototype.getBoundingClientRect;
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout, so the workspace is given a width
  HTMLElement.prototype.getBoundingClientRect = function rect() {
    return { ...originalRect.call(this), width: this.hasAttribute('data-workspace') ? workspaceWidth : 0 } as DOMRect;
  };
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no ResizeObserver that reports; this one reports once on observe
  vi.stubGlobal('ResizeObserver', class { constructor(private cb: () => void) {} observe() { this.cb(); } disconnect() {} });
  const zoom = {
    zoom: zoomValue, chrome, setting: 'width', pages: [{ width: 600, height: 800, textLeft: 0, textRight: 600 }], sizes: [{ width: 600, height: 800 }], board: { boardWidth: 600, slack: 0 },
    apply: vi.fn(), step: vi.fn(), actual: vi.fn(),
  } as unknown as Parameters<typeof HighlightWorkspace>[0]['zoom'];
  const marks = {
    state: { elements,activeElementId: null }, marker: DEFAULT_MARKER, rearm: vi.fn(), logAction: vi.fn(),
    dispatch: vi.fn(), undo: vi.fn(), redo: vi.fn(), canUndo: false, canRedo: false,
    pageTurns: {}, ...extra,
  } as unknown as Parameters<typeof HighlightWorkspace>[0]['marks'];
  const workspaceRef = { current: null as HTMLDivElement | null };
  container = document.createElement('div');
  document.body.appendChild(container);
  act(() => render(
    <Harness
      pdfDocument={{ getPage: () => (page ? Promise.resolve(page) : new Promise(() => {})) } as unknown as PDFDocumentProxy} numPages={1} pageLimit={1024 ** 3} fileName="a.pdf" zoom={zoom} marks={marks} undo={vi.fn()} redo={vi.fn()}
      setAnnouncement={vi.fn()} onDownload={vi.fn()} workspaceRef={workspaceRef} columnRef={{ current: null }}
      onToggleFullscreen={vi.fn()} fullscreen={full} pseudoFullscreen={false}
    />,
    container!,
  ));
  const restore = () => { HTMLElement.prototype.getBoundingClientRect = originalRect; };
  return { workspaceRef, marks, dispatch: marks.dispatch, column: container.querySelector<HTMLElement>('[data-editor-page-card]')!.parentElement!, restore };
}

describe('HighlightWorkspace notes (R28, R29)', () => {

  it('a wide workspace with a saved comment draws the rail inside the page column, beside its page, and widens the column', () => {
    const { column, restore } = mountNoted([mark, note], 1200);
    const card = column.querySelector('[data-editor-page-card]')!;
    expect(card.querySelector('[data-comment-rail]')).not.toBeNull();
    expect(column.style.width).toBe(`${600 + NOTES_W}px`);
    expect(container!.querySelector('[data-comment-sheet]')).toBeNull();
    restore();
  });

  it('PDK-229: the sheet for writing stays mounted on a wide workspace, and the pane does not', () => {
    const { restore } = mountNoted([mark, note], 1200);
    expect(container!.querySelector('[data-note-writer]')).not.toBeNull();
    expect(container!.querySelector('[data-note-pane]')).toBeNull();
    restore();
  });

  it('in the normal view the board is as wide as its column, rail included', () => {
    const { column, restore } = mountNoted([mark, note], 1200);
    expect(column.parentElement!.style.width).toBe(column.style.width);
    restore();
  });

  it('at zoom 1.5 in the normal view the notes column, the rail and the header keep the app sizes', () => {
    const { column, restore } = mountNoted([mark, note], 2000, {}, undefined, 1.5);
    const card = column.querySelector<HTMLElement>('[data-editor-page-card]')!;
    expect(column.style.width).toBe(`${600 * 1.5 + NOTES_W}px`);
    expect(card.style.getPropertyValue('--notes-w')).toBe(`${NOTES_W}px`);
    expect(card.querySelector<HTMLElement>('[data-notes-rail]')!.style.zoom).toBe('');
    expect(card.querySelector<HTMLElement>('[data-page-header]')!.style.zoom).toBe('');
    restore();
  });

  it('in full screen the column carries --chrome and the gap scales', () => {
    const { column, restore } = mountNoted([], 800, {}, undefined, 1.5, 1.5);
    expect(column.style.getPropertyValue('--chrome')).toBe('1.5');
    restore();
  });
  it('in full screen the board has no vertical padding and CSS centres a short column', () => {
    const { column, restore } = mountNoted([], 800, {}, undefined, 1.5, 1.5, true);
    const board = column.parentElement!;
    expect(board.style.paddingBlock).toBe('');
    expect(board.className).toContain(styles.fullscreenBoard);
    restore();
  });
  it('in the normal view the column has no --chrome and the board no vertical slack', () => {
    const { column, restore } = mountNoted([], 800);
    expect(column.style.getPropertyValue('--chrome')).toBe('');
    expect(column.parentElement!.style.paddingBlock).toBe('');
    expect(column.parentElement!.className).not.toContain(styles.fullscreenBoard);
    restore();
  });
  it('at zoom 1.5 in full screen the notes column, the rail and the header scale with the page', () => {
    const { column, restore } = mountNoted([mark, note], 2000, {}, undefined, 1.5, 1.5);
    const card = column.querySelector<HTMLElement>('[data-editor-page-card]')!;
    expect(column.style.width).toBe(`${600 * 1.5 + NOTES_W * 1.5}px`);
    expect(card.style.getPropertyValue('--notes-w')).toBe(`${NOTES_W * 1.5}px`);
    expect(card.querySelector<HTMLElement>('[data-notes-rail]')!.style.zoom).toBe('1.5');
    expect(card.querySelector<HTMLElement>('[data-page-header]')!.style.zoom).toBe('1.5');
    restore();
  });

  it('a workspace with no comment keeps the page alone', () => {
    const { column, restore } = mountNoted([mark], 1200);
    expect(column.querySelector('[data-comment-rail]')).toBeNull();
    expect(column.style.width).toBe('600px');
    restore();
  });

  it('measures the workspace itself: the same node is the workspace ref and the comments container', () => {
    const { workspaceRef, restore } = mountNoted([mark, note], 1200);
    expect(workspaceRef.current).toBe(container!.querySelector('[data-workspace]'));
    restore();
  });

  it('a narrow workspace has no rail and the column stays at the page width', () => {
    const { column, restore } = mountNoted([mark, note], 700);
    expect(column.querySelector('[data-comment-rail]')).toBeNull();
    expect(column.style.width).toBe('600px');
    restore();
  });

  it('with no comment Print still opens its menu, which says how notes get on the paper, in the row and in full screen', () => {
    for (const fullscreen of [false, true]) {
      vi.mocked(PrintSheets).mockClear();
      const ws = mount({ fullscreen, pseudoFullscreen: false });
      const trigger = (fullscreen ? ws : container!.querySelector('[data-editor-toolbar]')!).querySelector<HTMLElement>('button[aria-label="Print with notes"]')!;
      act(() => { trigger.click(); });
      const items = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')];
      expect(items.map((i) => i.getAttribute('aria-disabled'))).toEqual(['true', null]);
      act(() => { items[0].click(); });
      expect(vi.mocked(PrintSheets)).not.toHaveBeenCalled();
      act(() => { items[1].click(); });
      expect(printedWith()).toBe('none');
      act(() => render(null, container!));
    }
  });

  it('opens the print menu 8 px under the capsule in full screen, and under its own tile in the row', () => {
    mount({ fullscreen: false, pseudoFullscreen: false }, [mark, note]);
    const trigger = container!.querySelector<HTMLElement>('[data-editor-toolbar] button[aria-label="Print with notes"]')!;
    expect(trigger.getAttribute('aria-haspopup')).toBeTruthy();
    expect(trigger.querySelector(`.${toolbarStyles.chevron}`)).not.toBeNull();
    expect(trigger.parentElement!.classList.contains(toolbarStyles.dropdown)).toBe(true);
    act(() => { trigger.click(); });
    const items = [...document.querySelectorAll('[role="menu"] [role="menuitem"]')];
    expect(items.map((i) => i.querySelector('[data-print-name]')!.textContent)).toEqual(['Notes in the margin', 'Notes at the end', 'Pages only']);
    expect(items.every((i) => i.querySelector('svg'))).toBe(true);
    vi.mocked(PrintSheets).mockClear();
    act(() => { (items[1] as HTMLElement).click(); });
    expect(printedWith()).toBe('end');
    act(() => render(null, container!));
    for (const fullscreen of [true]) {
      const ws = mount({ fullscreen, pseudoFullscreen: false }, [mark, note]);
      const button = ws.querySelector<HTMLElement>('button[aria-label="Print with notes"]')!;
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout, so the button's box is given numbers
      vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({ left: 300, right: 340, bottom: 100 } as DOMRect);
      act(() => { button.click(); });
      const menu = ws.querySelector('[role="menu"]')!;
      expect((menu.parentElement as HTMLElement).style.top).toBe('108px');
      expect((menu.parentElement as HTMLElement).style.left).toBe('300px');
      act(() => render(null, container!));
    }
  });
});

describe('Download with its arrow, under 920 px', () => {
  // Forced: jsdom has no navigator.share, so the sheet is a function that waits for the test to answer it.
  let answer: { done(): void; refuse(): void } | null = null;
  const canShare = () => Object.defineProperty(navigator, 'share', {
    configurable: true, value: () => new Promise<void>((done, fail) => { answer = { done, refuse: () => fail(new Error('the tap ran out')) }; }),
  });
  afterEach(() => { delete (navigator as { share?: unknown }).share; answer = null; });
  const inRow = { fullscreen: false, pseudoFullscreen: false };
  const names = () => [...container!.querySelectorAll('[data-editor-toolbar] button')].map((b) => b.getAttribute('aria-label') ?? b.textContent);
  const items = () => [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')];
  const nameOf = (item: HTMLElement) => item.querySelector('span > span')!.textContent;
  const openMenu = () => act(() => container!.querySelector<HTMLElement>('[data-drive-arrow]')!.click());
  const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });
  const status = () => document.querySelector('[role="menu"] [data-share-status]')?.textContent;

  it('the row holds Download and the arrow in place of Print and Share; from 920 px they are buttons of their own', () => {
    canShare();
    setScreen({ width: 919 });
    mount(inRow);
    expect(names()).toEqual(['Marker', 'Undo', 'Redo', 'Full screen', 'Replace file', 'Download', t.saveMenu]);
    act(() => render(null, container!));
    setScreen({ width: 920 });
    mount(inRow);
    expect(names()).toEqual(['Marker', 'Undo', 'Redo', 'Full screen', 'Replace file', 'Print with notes', 'Share', 'Download']);
  });

  it('the menu holds Share, then the ways to print under their heading, and a choice prints and closes it', () => {
    canShare();
    setScreen({ width: 390 });
    mount(inRow, [mark, note]);
    openMenu();
    expect(items().map(nameOf)).toEqual(['Share', 'Notes in the margin', 'Notes at the end', 'Pages only']);
    expect(document.querySelector('[role="menu"] [role="group"]')!.getAttribute('aria-label')).toBe('Print with notes');
    vi.mocked(PrintSheets).mockClear();
    act(() => items()[2].click());
    expect(printedWith()).toBe('end');
    expect(items()).toEqual([]);
  });

  it('a browser that cannot share has the ways to print alone', () => {
    setScreen({ width: 390 });
    mount(inRow);
    openMenu();
    expect(items().map(nameOf)).toEqual(['Notes in the margin', 'Pages only']);
  });

  it('Share keeps the menu open while the file is made, asks for another tap when it took too long, and closes once the sheet is done', async () => {
    canShare();
    setScreen({ width: 390 });
    let made!: () => void;
    mount(inRow, [], undefined, () => new Promise((resolve) => { made = () => resolve(pdf()); }));
    openMenu();
    act(() => items()[0].click());
    expect(status()).toBe(t.sharePreparing);
    made();
    await settle();
    answer!.refuse();
    await settle();
    expect(status()).toBe(t.shareReady);
    act(() => items()[0].click());
    expect(items()).not.toEqual([]);
    answer!.done();
    await settle();
    expect(items()).toEqual([]);
  });

  it('a menu left open as the window crosses 920 px is closed when its button comes back', () => {
    setScreen({ width: 919 });
    mount(inRow);
    openMenu();
    expect(items()).not.toEqual([]);
    act(() => setScreen({ width: 920 }));
    expect(items()).toEqual([]);
    act(() => { container!.querySelector<HTMLElement>('[data-print] button')!.click(); });
    expect(items()).not.toEqual([]);
    act(() => setScreen({ width: 919 }));
    expect(items()).toEqual([]);
    act(() => setScreen({ width: 920 }));
    expect(items()).toEqual([]);
  });

  it('a file that could not be made says so in the menu', async () => {
    canShare();
    setScreen({ width: 390 });
    mount(inRow, [], undefined, async () => null);
    openMenu();
    act(() => items()[0].click());
    await settle();
    expect(status()).toBe(t.shareError);
  });
});

describe('HighlightWorkspace comment markers', () => {

  it('a commented mark wears no comment marker on a phone either', () => {
    const { restore } = mountNoted([mark, note], 700);
    expect(container!.querySelector('[data-comment-marker]')).toBeNull();
    restore();
  });
});

describe('HighlightWorkspace page header (Rotate and Clear page)', () => {

  it('shows Rotate and Clear page, and each calls the marks with the page index; Rotate hands over the page as shown', async () => {
    const { dispatch, restore } = mountNoted([mark], 700, {}, { view: [0, 0, 600, 800], rotate: 0, getTextContent: () => Promise.resolve({ items: [] }) });
    await act(async () => { await Promise.resolve(); });
    const header = container!.querySelector<HTMLElement>('[data-editor-page-header]')!;
    const button = (text: string) => [...header.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
    act(() => { button('Rotate').click(); });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'ROTATE_PAGE', payload: expect.objectContaining({ pageIndex: 0, geometry: expect.objectContaining({ width: 600, height: 800 }) }) }));
    act(() => { button('Clear page').click(); });
    expect(dispatch).toHaveBeenCalledWith({ type: 'CLEAR_PAGE', payload: 0 });
    restore();
  });

  it('has no Clear page on a page without marks', () => {
    const { restore } = mountNoted([], 700);
    const header = container!.querySelector<HTMLElement>('[data-editor-page-header]')!;
    expect([...header.querySelectorAll('button')].some((b) => b.textContent?.includes('Clear page'))).toBe(false);
    expect([...header.querySelectorAll('button')].some((b) => b.textContent?.includes('Rotate'))).toBe(true);
    restore();
  });
});
