import { render } from 'preact';
import type { ComponentChildren, ComponentProps } from 'preact';
import { useReducer } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setScreen } from '../../../test/support/screen.ts';
import type { OpeningLines } from './pdfWorkspaceProps.ts';
import PdfWorkspace from './PdfWorkspace.tsx';
import { ToolShellContext } from '#shell/ToolShell.tsx';
import { rememberRecentWhiteoutColor } from '#editor/workspace/preferenceStore.ts';
import { samplePageColor } from '../lib/whiteoutPageColor.ts';
// Asserts the is-processing state class; the page overlay has no role or attribute, so it is found by class.
import { createPageGeometry } from '#editor/geometry/coords.ts';
import { turnGeometry } from '#editor/geometry/pageTurn.ts';
import { topKeepingInkCentre } from '../lib/combPlacement.ts';
import { textElementLayout } from '#editor/text/textLayout.js';
import type { RectangleElement, MarkElement, TextElement } from '#editor/model/editorModel.ts';
import { SignToolContext, reducer, useSignTool, type SignToolAction, type SignToolState } from './SignToolContext.tsx';
import { useTurnedPages } from '../hooks/useTurnedPages.ts';
import { englishSignMessages } from '../messages';
import { useSignHistory } from '../hooks/useSignHistory.ts';
import { FillContext, FILL_OFF } from './fill/FillContext.tsx';
import { SavedSignaturesContext, type SavedSignaturesContextValue } from './SavedSignaturesContext.tsx';

const pageSize = createPageGeometry({ cropBox: { x: 0, y: 0, width: 600, height: 800 } });

function required<T extends Element>(element: T | null, description: string): T {
  if (!element) throw new Error(`Expected ${description} to exist`);
  return element;
}

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return new DOMRect(left, top, width, height);
}

function textElement(id: string, overrides: Partial<TextElement> = {}): TextElement {
  return { id, type: 'text', pageIndex: 0, left: 0, top: 0, text: '', ...overrides };
}

function markElement(id: string, overrides: Partial<MarkElement> = {}): MarkElement {
  return { id, type: 'symbol', pageIndex: 0, left: 0, top: 0, width: 5, height: 5, ...overrides };
}

function rectangleElement(id: string, overrides: Partial<RectangleElement> = {}): RectangleElement {
  return { id, type: 'rectangle', pageIndex: 0, left: 0, top: 0, width: 0, height: 0, ...overrides };
}

function testState(overrides: Partial<SignToolState> = {}): SignToolState {
  return {
    selectedTool: null,
    toolLocked: false,
    elements: [],
    activeElementId: null,
    editingElementId: null,
    actionHistory: [],
    redoHistory: [],
    pageTurns: {},
    documentRevision: 0,
    carried: {},
    // SIGN-35: the app-wide style layer PdfWorkspace now resolves alongside
    // `carried` (useDocumentStyle) - empty by default so every existing test
    // still exercises `carried` alone.
    appStyle: {},
    ...overrides,
  };
}

function mount(vnode: ComponentChildren): HTMLDivElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    render(vnode, host);
  });
  return host;
}

// A Provider's `value` replaces the context's own default outright rather than
// merging with it, so this mirrors SavedSignaturesContext.tsx's real default.
function defaultSavedSignatures(overrides: Partial<SavedSignaturesContextValue> = {}): SavedSignaturesContextValue {
  return {
    savedSignatures: [],
    activeSignature: null,
    setActiveSignature: vi.fn(),
    onDeleteSavedSignature: vi.fn(),
    ...overrides
  };
}

// The flat shape the tests were written against; defaultProps maps it onto PdfWorkspace's groups.
type FlatProps = {
  status: ComponentProps<typeof PdfWorkspace>['status'];
  isPseudoFullscreen: boolean;
  workspaceRef: { current: HTMLDivElement | null };
  numPages: number;
  pageSizes: (typeof pageSize)[];
  formRegions?: ComponentProps<typeof PdfWorkspace>['document']['formRegions'];
  pdfDocument: ComponentProps<typeof PdfWorkspace>['document']['pdfDocument'];
  pageWrapperRefs: { current: (HTMLDivElement | null)[] };
  setTempPlacement: ComponentProps<typeof PdfWorkspace>['signature']['hold'];
  onUndo: () => void;
  onRedo: () => void;
  setDialogOpen: (open: boolean) => void;
  logAction: ComponentProps<typeof PdfWorkspace>['history']['log'];
  handleSavePdf: () => void;
  handleDownloadPdf: () => void;
  handleSharePdf: () => void;
  setAnnouncement: (msg: string) => void;
  toggleFullscreen: () => void;
  isFullscreen: boolean;
  placeSignatureAt: ComponentProps<typeof PdfWorkspace>['signature']['placeAt'];
  canSharePdf?: boolean;
  shareReady?: boolean;
  handoffExport?: boolean;
  handoffBusy?: boolean;
  handoffFailed?: boolean;
  onHandoff?: (tool: string) => void;
  errorDetail?: string | null;
  opening?: OpeningLines;
  fieldNavigation?: ComponentProps<typeof PdfWorkspace>['fieldNavigation'];
  messages?: ComponentProps<typeof PdfWorkspace>['messages'];
};

function defaultProps(overrides: Partial<FlatProps> = {}): Omit<ComponentProps<typeof PdfWorkspace>, 'turned'> {
  const f: FlatProps = {
    status: 'editing',
    isPseudoFullscreen: false,
    workspaceRef: { current: null },
    numPages: 1,
    pageSizes: [pageSize],
    pdfDocument: null,
    pageWrapperRefs: { current: [] },
    setTempPlacement: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    setDialogOpen: vi.fn(),
    logAction: vi.fn(),
    handleSavePdf: vi.fn(),
    handleDownloadPdf: vi.fn(),
    handleSharePdf: vi.fn(),
    setAnnouncement: vi.fn(),
    toggleFullscreen: vi.fn(),
    isFullscreen: false,
    placeSignatureAt: vi.fn(),
    ...overrides
  };
  return {
    status: f.status,
    errorDetail: f.errorDetail,
    opening: f.opening,
    fieldNavigation: f.fieldNavigation,
    messages: f.messages,
    document: { numPages: f.numPages, pageSizes: f.pageSizes, formRegions: f.formRegions, pdfDocument: f.pdfDocument },
    refs: { workspace: f.workspaceRef, pageWrappers: f.pageWrapperRefs },
    fullscreen: { isPseudo: f.isPseudoFullscreen, active: f.isFullscreen, toggle: f.toggleFullscreen },
    history: { log: f.logAction, undo: f.onUndo, redo: f.onRedo },
    output: { save: f.handleSavePdf, download: f.handleDownloadPdf, share: f.handleSharePdf, canShare: f.canSharePdf, shareReady: f.shareReady },
    handoff: { exportReady: f.handoffExport, busy: f.handoffBusy, failed: f.handoffFailed, onHandoff: f.onHandoff },
    signature: { hold: f.setTempPlacement, showDialog: f.setDialogOpen, placeAt: f.placeSignatureAt },
    announce: f.setAnnouncement
  };
}

// Builds (without mounting) the tree PdfWorkspace now needs: SignToolContext
// already existed; SignDefaultsContext and SavedSignaturesContext moved the
// creation-defaults and saved-signature clusters out of props in E8.B3.
// Exposed separately from mountWorkspace() so a test that re-renders with a
// changed prop (see "keeps the same rendered page mounted while signing") can
// build the same tree twice against the same host.
interface WorkspaceTreeOptions {
  state: SignToolState;
  dispatch?: (action: SignToolAction) => void;
  props?: Partial<FlatProps>;
  savedSignatures?: Partial<SavedSignaturesContextValue>;
}

// SIGN-43: PdfSignTool derives the turned pages once and hands them down; this does the same.
function TurnedWorkspace(props: Omit<ComponentProps<typeof PdfWorkspace>, 'turned'>) {
  const { state, dispatch } = useSignTool();
  const turned = useTurnedPages({
    filePageSizes: props.document.pageSizes,
    fileFormRegions: props.document.formRegions ?? { detection: 'pending', combs: [], checkboxes: [], cells: [], pageDirections: [] },
    pageTurns: state.pageTurns, dispatch, announce: props.announce, t: { ...englishSignMessages, ...props.messages },
  });
  return <PdfWorkspace {...props} document={{ ...props.document, pageSizes: turned.pageSizes, formRegions: turned.formRegions }} turned={turned} />;
}

function workspaceTree({ state, dispatch = vi.fn<(action: SignToolAction) => void>(), props = {}, savedSignatures = {} }: WorkspaceTreeOptions) {
  return (
    <SignToolContext.Provider value={{ state, dispatch }}>
        <SavedSignaturesContext.Provider value={defaultSavedSignatures(savedSignatures)}>
          <TurnedWorkspace {...defaultProps(props)} />
        </SavedSignaturesContext.Provider>
    </SignToolContext.Provider>
  );
}

function mountWorkspace(args: WorkspaceTreeOptions): HTMLDivElement {
  return mount(workspaceTree(args));
}

// UNDO-04: the tests below need real history bookkeeping (session grouping,
// coalescing), which a mocked dispatch never produces. This runs the same
// `reducer` SignToolProvider does and stashes its live state onto a ref the
// test can read after each `act()`, since there is no other probe onto
// actionHistory from outside the tree.
interface StatefulWorkspaceOptions {
  initialState: SignToolState;
  stateRef: { current: SignToolState };
  props?: Partial<FlatProps>;
  savedSignatures?: Partial<SavedSignaturesContextValue>;
  // SIGN-39: the undo/redo test below needs to dispatch 'UNDO' directly
  // (PdfWorkspace's real Undo button only calls the mocked `onUndo` prop),
  // so this stashes the reducer's own dispatch the same way stateRef stashes
  // its state.
  dispatchRef?: { current: (action: SignToolAction) => void };
}

function StatefulWorkspace({ initialState, stateRef, props = {}, savedSignatures = {}, dispatchRef }: StatefulWorkspaceOptions) {
  const [state, dispatch] = useReducer(reducer, initialState);
  stateRef.current = state;
  if (dispatchRef) dispatchRef.current = dispatch;
  const { logAction } = useSignHistory({ dispatch, actionHistory: state.actionHistory, redoHistory: state.redoHistory, setAnnouncement: () => {}, messages: englishSignMessages });
  return (
    <SignToolContext.Provider value={{ state, dispatch }}>
      <SavedSignaturesContext.Provider value={defaultSavedSignatures(savedSignatures)}>
        <TurnedWorkspace {...defaultProps({ logAction, ...props })} />
      </SavedSignaturesContext.Provider>
    </SignToolContext.Provider>
  );
}

function mountStatefulWorkspace(options: StatefulWorkspaceOptions): HTMLDivElement {
  return mount(<StatefulWorkspace {...options} />);
}

// The real sampler runs; the two tests that need a page colour paint a real canvas for it to read.
vi.mock('../lib/whiteoutPageColor.ts', { spy: true });

describe('PdfWorkspace Component', () => {
  let host: HTMLDivElement | null = null;

  afterEach(() => {
    vi.mocked(samplePageColor).mockReset();
    if (host) {
      act(() => {
        render(null, host!);
      });
      document.body.removeChild(host);
      host = null;
    }
  });

  // MEM-44 offline, PDK-177 a reader that did not load: the file is fine, so the card is that one line.
  it('shows only the line for why the open failed, when there is one', () => {
    host = mountWorkspace({ state: testState(), props: { status: 'error', opening: { failureLine: 'The reader did not load.', keptLine: null, stillOpenLine: null } } });
    const card = host.querySelector('[role="alert"]')!;
    expect(card.textContent).toContain('The reader did not load.');
    expect(card.textContent).not.toContain(englishSignMessages.signingStoppedLabel);
    expect(card.textContent).not.toContain(englishSignMessages.pdfDidntOpenBody);
  });

  it('says a PDF that did not open may be damaged, and where the one it replaced is (PDK-253)', () => {
    host = mountWorkspace({ state: testState(), props: { status: 'error', opening: { failureLine: null, keptLine: 'lease.pdf is in your recent files.', stillOpenLine: null } } });
    const text = host.querySelector('[role="alert"]')!.textContent;
    expect(text).toContain('This PDF didn’t open. The file may be damaged. Try a fresh copy of it. lease.pdf is in your recent files.');
    expect(text).not.toContain(englishSignMessages.signingStoppedLabel);
  });

  it('says over the open document that its replacement did not open (PDK-253)', () => {
    host = mountWorkspace({ state: testState(), props: { opening: { failureLine: null, keptLine: null, stillOpenLine: 'lease.pdf is still open.' } } });
    expect(host.querySelector('[data-still-open]')!.textContent).toBe('lease.pdf is still open.');
  });

  // PDK-144: the toolbar, which holds Replace, never mounts after a failed open, and the saved file is reopened on
  // every visit, so without this a file that cannot open leaves no way to another one.
  it.each(['Offline.', null] as const)('a failed open (%s) offers another file', (failureLine) => {
    const requestReplace = vi.fn();
    host = mount(
      <ToolShellContext.Provider value={{ requestReplace, requestClear: vi.fn() }}>
        {workspaceTree({ state: testState(), props: { status: 'error', opening: { failureLine, keptLine: null, stillOpenLine: null } } })}
      </ToolShellContext.Provider>,
    );
    act(() => required(host!.querySelector<HTMLButtonElement>('[role="alert"] button'), 'the Replace button').click());
    expect(requestReplace).toHaveBeenCalledOnce();
  });

  it('a failed download keeps its message alone: the toolbar is there', () => {
    host = mountWorkspace({ state: testState(), props: { status: 'editing', errorDetail: 'No room' } });
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('No room');
    expect(host.querySelector('[role="alert"] button')).toBeNull();
  });

  it('keeps the same rendered page mounted while signing', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    const state = testState();

    host = mountWorkspace({ state, dispatch });
    const pageBefore = host.querySelector('[data-sign-page-surface]');

    act(() => {
      render(workspaceTree({ state, dispatch, props: { status: 'signing' } }), host!);
    });

    expect(host.querySelector('[data-sign-page-surface]')).toBe(pageBefore);
    const workspace = required(host.querySelector('[data-workspace]'), 'workspace');
    expect(workspace.hasAttribute('data-processing')).toBe(true);
    expect(workspace.getAttribute('aria-busy')).toBe('true');
  });

  it('commits drag-drawn geometry once on release, then ensures its minimum size', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    const state = testState({
      selectedTool: 'rectangle', // select a drag-drawn tool
    });

    host = mountWorkspace({ state, dispatch });

    const overlay = required(host.querySelector<HTMLDivElement>('[data-page-overlay]'), 'page overlay');

    // Mock bounding rectangle so coordinate calculations resolve nicely
    overlay.getBoundingClientRect = () => rect(100, 100, 1000, 1000);

    // 1. Simulate mousedown at clientX: 500, clientY: 300
    // Relative to overlay: x = 500 - 100 = 400 (40%), y = 300 - 100 = 200 (20%)
    act(() => {
      overlay.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          clientX: 500,
          clientY: 300
        })
      );
    });

    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(dispatch.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        type: 'ADD_ELEMENT',
        payload: expect.objectContaining({
          type: 'rectangle',
          left: 40,
          top: 20,
          width: 0,
          height: 0
        })
      })
    );
    expect(dispatch.mock.calls[1][0]).toEqual(
      expect.objectContaining({
        type: 'SET_ACTIVE_ELEMENT_ID'
      })
    );

    // 2. Simulate mousemove to clientX: 600, clientY: 450
    // Delta dx = 100 (10% of 1000), dy = 150 (15% of 1000)
    act(() => {
      window.dispatchEvent(
        new MouseEvent('mousemove', {
          bubbles: true,
          clientX: 600,
          clientY: 450
        })
      );
    });

    expect(dispatch).toHaveBeenCalledTimes(2);

    // 3. Simulate mouseup to complete the gesture
    act(() => {
      window.dispatchEvent(
        new MouseEvent('mouseup', {
          bubbles: true
        })
      );
    });

    expect(dispatch).toHaveBeenCalledTimes(5);
    expect(dispatch.mock.calls[2][0]).toEqual(
      expect.objectContaining({
        type: 'UPDATE_ELEMENT',
        payload: expect.objectContaining({
          changes: expect.objectContaining({
            left: 40,
            top: 20,
            width: 10,
            height: 15
          })
        })
      })
    );
    expect(dispatch.mock.calls[3][0]).toEqual(
      expect.objectContaining({
        type: 'ENSURE_MINIMUM_SIZE',
        payload: expect.objectContaining({
          tool: 'rectangle',
          rectWidth: 1000,
          rectHeight: 1000,
          startLeftPercent: 40,
          startTopPercent: 20
        })
      })
    );
    // The drawn shape is the tool's one placement, so the tool disarms itself
    // and the next click on empty page area deselects instead of drawing again.
    expect(dispatch.mock.calls[4][0]).toEqual({ type: 'DISARM_TOOL' });
  });

  // QUAL-44: this used to be a Playwright case. The gesture hook's own unit
  // calls its handler directly, so only a real touchstart on the overlay proves
  // the overlay forwards it and the drawing touchmove gets cancelled.
  it('cancels the touchmove of a touch drag-drawn shape, so the page does not scroll under the finger', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    const state = testState({ selectedTool: 'rectangle' });
    host = mountWorkspace({ state, dispatch });
    const overlay = required(host.querySelector<HTMLDivElement>('[data-page-overlay]'), 'page overlay');
    overlay.getBoundingClientRect = () => rect(100, 100, 1000, 1000);
    // Plain point literals, as in the MOBI-30 tests below.
    const touch = (clientX: number, clientY: number) => ({ clientX, clientY, identifier: 1, target: overlay }) as unknown as Touch;

    act(() => {
      overlay.dispatchEvent(new TouchEvent('touchstart', {
        touches: [touch(500, 300)], changedTouches: [touch(500, 300)], bubbles: true, cancelable: true,
      }));
    });
    const move = new TouchEvent('touchmove', {
      touches: [touch(600, 450)], changedTouches: [touch(600, 450)], bubbles: true, cancelable: true,
    });
    act(() => { window.dispatchEvent(move); });
    act(() => { window.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [touch(600, 450)], bubbles: true, cancelable: true })); });

    expect(move.defaultPrevented).toBe(true);
  });

  it('renders a selected mark with its chosen mark and color in the editor', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    const state = testState({
      elements: [markElement('symbol-1', { left: 20, top: 20, width: 8, height: 6, mark: 'x', color: '#000000' })],
      activeElementId: 'symbol-1',
    });

    host = mountWorkspace({ state, dispatch });

    const markEl = required(host.querySelector('[data-editor-element]'), 'mark element');
    const colorHost = required(markEl.querySelector<HTMLElement>('div[style*="color"]'), 'mark color host');
    // The cross's editor path now matches the exporter's (markGlyphs.ts).
    const path = markEl.querySelector('path[d*="M4 4L20 20"]');

    expect(markEl.hasAttribute('data-editor-active')).toBe(true);
    expect(colorHost.style.color).toBe('rgb(0, 0, 0)');
    expect(path).not.toBeNull();
  });

  it('remembers a resized mark size for the next placed mark', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    const state = testState({
      elements: [markElement('symbol-1', { left: 20, top: 20, mark: 'check', color: '#000000' })],
      activeElementId: 'symbol-1',
    });

    host = mountWorkspace({ state, dispatch });

    const pageWrapper = required(host.querySelector<HTMLDivElement>('[data-sign-page-surface]'), 'page wrapper');
    pageWrapper.getBoundingClientRect = () => rect(0, 0, 1000, 1000);

    const handle = required(host.querySelector('[data-editor-resizer="bottom-right"]'), 'bottom-right resizer');

    // Drag the corner 100px right on a 1000px-wide page: +10% width.
    act(() => {
      handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 300, clientY: 300 }));
    });
    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 400, clientY: 300 }));
    });
    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 400, clientY: 300 }));
    });

    // Bug: a resized mark must set the size for the next one placed, so
    // repeated check marks don't each need re-sizing by hand.
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_CARRIED', payload: expect.objectContaining({ symbolWidth: 15 }) });
  });

  it('remembers a switched mark for the next placed mark', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    const state = testState({ elements: [markElement('symbol-1', { left: 20, top: 20, mark: 'check', color: '#000000' })], activeElementId: 'symbol-1' });

    host = mountWorkspace({ state, dispatch });

    const xButton = required(host.querySelector<HTMLButtonElement>('button[title="X mark"]'), 'X mark button');

    act(() => {
      xButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // Bug: switching a placed mark from check to X must set the mark for the
    // next one placed, so it doesn't silently reset to check.
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_CARRIED', payload: expect.objectContaining({ symbolMark: 'x' }) });
  });

  it('places a new mark with the last remembered mark, not always a check mark', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    const state = testState({ selectedTool: 'symbol', carried: { symbolMark: 'x' } });

    host = mountWorkspace({ state, dispatch });

    const overlay = required(host.querySelector<HTMLDivElement>('[data-page-overlay]'), 'page overlay');
    overlay.getBoundingClientRect = () => rect(0, 0, 1000, 1000);

    act(() => {
      overlay.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 300, clientY: 300 }));
    });

    const addedCall = dispatch.mock.calls.find(
      (call): call is [Extract<SignToolAction, { type: 'ADD_ELEMENT' }>] => call[0].type === 'ADD_ELEMENT',
    );
    const added = addedCall?.[0].payload;
    expect(added?.type).toBe('symbol');
    if (added?.type !== 'symbol') throw new Error('Expected a symbol element');
    expect(added?.mark).toBe('x');
  });

  it('remembers edited text size, color, and typed direction for the next text element', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    const state = testState({ elements: [textElement('text-1', { left: 20, top: 20, text: 'hey', fontSize: 16, fontFamily: 'Arimo', color: '#000000', textDirection: 'ltr' })], activeElementId: 'text-1' });

    host = mountWorkspace({ state, dispatch });

    const increaseFont = required(host.querySelector<HTMLButtonElement>('button[title="Increase font size"]'), 'increase font button');
    act(() => {
      increaseFont.click();
    });

    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_CARRIED', payload: expect.objectContaining({ fontSize: 17 }) });
    expect(dispatch).toHaveBeenCalledWith({
      type: 'UPDATE_ELEMENT',
      payload: { id: 'text-1', changes: { fontSize: 17 } }
    });

    const colorTrigger = required(host.querySelector<HTMLButtonElement>('button[title="Text color"]'), 'text color button');
    act(() => {
      colorTrigger.click();
    });

    const redSwatch = required(document.body.querySelector<HTMLButtonElement>('[data-editor-color-swatch][title="Red"]'), 'red color swatch');
    act(() => {
      redSwatch.click();
    });

    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_CARRIED', payload: expect.objectContaining({ color: '#d8342b' }) });
    expect(dispatch).toHaveBeenCalledWith({
      type: 'UPDATE_ELEMENT',
      payload: { id: 'text-1', changes: { color: '#d8342b' } }
    });

    const textarea = required(host.querySelector<HTMLTextAreaElement>('textarea[data-editor-text-input]'), 'text editor');
    act(() => {
      textarea.value = 'שלום';
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_CARRIED', payload: expect.objectContaining({ direction: 'rtl' }) });

    act(() => {
      textarea.value = 'hello';
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_CARRIED', payload: expect.objectContaining({ direction: 'ltr' }) });
  });

  // SIGN-33 (formerly SIGN-32 reopened): the document's carried direction
  // (state.carried.direction, set by whatever direction typing or an
  // explicit toggle last ended up in - see the "typing a script switch" test
  // below) - never a per-element or browser-wide preference - so it survives
  // whichever element is selected.
  it('creates a new text field in the document\'s carried direction', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    const state = testState({ selectedTool: 'text', carried: { direction: 'rtl' } });

    host = mountWorkspace({ state, dispatch });
    const overlay = required(host.querySelector<HTMLDivElement>('[data-page-overlay]'), 'page overlay');
    overlay.getBoundingClientRect = () => rect(0, 0, 1000, 1000);

    act(() => {
      overlay.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 300, clientY: 300 }));
    });

    const addedCall = dispatch.mock.calls.find(
      (call): call is [Extract<SignToolAction, { type: 'ADD_ELEMENT' }>] => call[0].type === 'ADD_ELEMENT',
    );
    const added = addedCall?.[0].payload;
    expect(added).toMatchObject({ type: 'text', text: '', textDirection: 'rtl' });
  });

  it('creates a new text field with no direction set on a fresh document (nothing carried yet auto-detects)', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    const state = testState({ selectedTool: 'text' });

    host = mountWorkspace({ state, dispatch });
    const overlay = required(host.querySelector<HTMLDivElement>('[data-page-overlay]'), 'page overlay');
    overlay.getBoundingClientRect = () => rect(0, 0, 1000, 1000);

    act(() => {
      overlay.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 300, clientY: 300 }));
    });

    const addedCall = dispatch.mock.calls.find(
      (call): call is [Extract<SignToolAction, { type: 'ADD_ELEMENT' }>] => call[0].type === 'ADD_ELEMENT',
    );
    const added = addedCall?.[0].payload;
    expect(added).not.toHaveProperty('textDirection');
  });

  // SIGN-32 reopened: typing another script switches an unpicked element's
  // font (TextNode's fontFamilyExplicit:false path) and its effective
  // direction; both become the document's carried values through
  // makeOnChange's rememberFont/rememberDirection, so the next field placed
  // takes them without retyping or re-picking. Caveat is Latin-only
  // (fonts-and-text.md), so Hebrew content forces a real substitution rather
  // than a font that already happens to cover both scripts.
  it('typing a script switch remembers both the resolved font and the detected direction', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    const state = testState({
      elements: [textElement('text-1', { left: 20, top: 20, text: '', fontFamily: 'Caveat', fontFamilyExplicit: false })],
      activeElementId: 'text-1',
      editingElementId: 'text-1',
    });

    host = mountWorkspace({ state, dispatch });

    const textarea = required(host.querySelector<HTMLTextAreaElement>('textarea[data-editor-text-input]'), 'text editor');
    act(() => {
      textarea.value = 'שלום';
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_CARRIED', payload: expect.objectContaining({ font: 'Gveret Levin' }) });
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_CARRIED', payload: expect.objectContaining({ direction: 'rtl' }) });
  });

  it('switching back to Latin text in a later element carries its own resulting direction', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    // Already mid-Hebrew, from an earlier element's typing (fontFamilyExplicit
    // stays false: nothing has been explicitly picked on this one either).
    const state = testState({
      elements: [textElement('text-2', { left: 20, top: 20, text: 'שלום', fontFamily: 'Gveret Levin', fontFamilyExplicit: false, textDirection: 'rtl' })],
      activeElementId: 'text-2',
      editingElementId: 'text-2',
      carried: { font: 'Gveret Levin', direction: 'rtl' },
    });

    host = mountWorkspace({ state, dispatch });

    const textarea = required(host.querySelector<HTMLTextAreaElement>('textarea[data-editor-text-input]'), 'text editor');
    act(() => {
      textarea.value = 'Hello';
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // Keep it simple and predictable: whatever the element ends up in
    // carries. Gveret Levin already covers Latin (it stays the family, so
    // typing here never touches fontFamily and rememberFont is never called
    // for it - resolveFontSubstitution only fires on a real substitution),
    // but the detected direction still switches back to LTR.
    expect(dispatch.mock.calls.some(([action]) => action.type === 'SET_CARRIED' && 'font' in action.payload)).toBe(false);
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_CARRIED', payload: expect.objectContaining({ direction: 'ltr' }) });
  });

  it('coordinates both export locations from one blocking-field preflight and reviews the first field', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    const setAnnouncement = vi.fn();
    const state = testState({
      elements: [
        textElement('needs-font', { left: 20, top: 20, text: '😀', fontFamily: 'Arimo', fontSize: 12 }),
        textElement('safe', { left: 40, top: 40, text: 'Name', fontFamily: 'Arimo', fontSize: 12 }),
      ],
    });

    host = mountWorkspace({ state, dispatch, props: { canSharePdf: true, setAnnouncement } });

    const notice = host.querySelector('[data-sign-export-readiness]');
    expect(notice?.textContent).toContain('1 text field needs attention');
    expect(notice?.textContent).not.toContain('😀');

    const topExportButtons = host.querySelectorAll('button[aria-describedby="sign-export-readiness"]');
    expect(topExportButtons).toHaveLength(4);
    Array.from(topExportButtons).forEach((button) => expect((button as HTMLButtonElement).disabled).toBe(true));

    const reviewButton = Array.from(notice!.querySelectorAll('button')).find((button) => button.textContent === 'Review fields');
    act(() => {
      reviewButton!.click();
    });
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_ACTIVE_ELEMENT_ID', payload: 'needs-font' });
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_EDITING_ELEMENT_ID', payload: 'needs-font' });
    expect(setAnnouncement).toHaveBeenCalledWith('Showing the first text field that needs attention.');
  });

  it('remembers edited shape thickness for the next placed shape', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    const state = testState({ elements: [rectangleElement('rect-1', { left: 20, top: 20, width: 12, height: 6, color: '#1463ff', strokeWidth: 3 })], activeElementId: 'rect-1' });

    host = mountWorkspace({ state, dispatch });

    const thicknessTrigger = required(host.querySelector<HTMLButtonElement>('button[title="Line thickness"]'), 'line thickness button');
    act(() => {
      thicknessTrigger.click();
    });

    const thickOption = required(document.body.querySelector<HTMLButtonElement>('[data-editor-thickness][title="12px thickness"]'), '12px thickness option');
    act(() => {
      thickOption.click();
    });

    // Bug: editing an existing shape's thickness must be remembered for the
    // next shape placement, same as color/font/direction already are.
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_CARRIED', payload: expect.objectContaining({ strokeWidth: 12 }) });
    expect(dispatch).toHaveBeenCalledWith({
      type: 'UPDATE_ELEMENT',
      payload: { id: 'rect-1', changes: { strokeWidth: 12 } }
    });
  });

  it('keeps whiteout color independent from the active text/shape color defaults', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    const state = testState({ selectedTool: 'whiteout', elements: [textElement('text-1', { left: 20, top: 20, text: 'red text', fontSize: 16, fontFamily: 'Arimo', color: '#d8342b', textDirection: 'ltr' })], activeElementId: 'text-1', carried: { color: '#1463ff', whiteoutColor: '#ffffff' } });

    host = mountWorkspace({ state, dispatch });

    const overlay = required(host.querySelector<HTMLDivElement>('[data-page-overlay]'), 'page overlay');
    overlay.getBoundingClientRect = () => rect(0, 0, 600, 800);

    act(() => {
      overlay.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 120, clientY: 160 }));
    });

    const addedCall = dispatch.mock.calls.find(
      (call): call is [Extract<SignToolAction, { type: 'ADD_ELEMENT' }>] => call[0].type === 'ADD_ELEMENT',
    );
    const added = addedCall?.[0].payload;
    expect(added).toMatchObject({
      type: 'whiteout',
      color: '#ffffff'
    });
  });

  describe('whiteout follows the page', () => {
    const whiteout = (over: Record<string, unknown> = {}) => ({
      id: 'w1', type: 'whiteout', pageIndex: 0, left: 10, top: 10, width: 20, height: 10, color: '#336699', colorMode: 'custom', ...over,
    }) as unknown as SignToolState['elements'][number];
    const mountActive = (el: SignToolState['elements'][number]) => {
      const stateRef = { current: testState() };
      host = mountStatefulWorkspace({ initialState: testState({ elements: [el], activeElementId: el.id }), stateRef });
      return stateRef;
    };
    const click = (selector: string) => act(() => { required(host!.querySelector<HTMLElement>(selector), selector).click(); });
    // The page's own canvas (a real jsdom canvas), filled with the page colour the real sampler then reads.
    const paintPage = (color: string) => {
      const canvas = required(host!.querySelector<HTMLCanvasElement>('[data-sign-page-surface="0"] canvas'), 'the page canvas');
      canvas.width = 600;
      canvas.height = 800;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Expected a 2d context');
      context.fillStyle = color;
      context.fillRect(0, 0, 600, 800);
    };

    it('marks each page surface with its index, for the page sampler and the eyedropper', () => {
      host = mountWorkspace({ state: testState() });
      expect(host.querySelector('[data-sign-page-surface]')?.getAttribute('data-sign-page-surface')).toBe('0');
    });

    it('Auto restores following the page: the sampled colour joins the same single history entry, nothing is carried', () => {
      const stateRef = mountActive(whiteout());
      paintPage('#f0e0d0');
      click('[data-whiteout-color-auto]');
      expect(stateRef.current.elements[0]).toMatchObject({ colorMode: 'auto', color: '#f0e0d0' });
      expect(stateRef.current.actionHistory).toHaveLength(1);
      expect(stateRef.current.carried.whiteoutColor).toBeUndefined();
    });

    it('a custom pick turns following off and carries the colour for the next whiteout', () => {
      localStorage.clear();
      rememberRecentWhiteoutColor('#112233', []);
      const stateRef = mountActive(whiteout({ colorMode: 'auto', color: '#ffffff' }));
      click('[data-whiteout-color-recent="#112233"]');
      expect(stateRef.current.elements[0]).toMatchObject({ colorMode: 'custom', color: '#112233' });
      expect(stateRef.current.carried.whiteoutColor).toBe('#112233');
    });

    it('Duplicate of an auto whiteout samples the page at the copy\'s spot; a custom copy keeps its colour', () => {
      let stateRef = mountActive(whiteout({ colorMode: 'auto', color: '#ffffff' }));
      paintPage('#aabbcc');
      click('button[title="Duplicate"]');
      expect(stateRef.current.elements[1]).toMatchObject({ colorMode: 'auto', color: '#aabbcc', left: 14, top: 14 });
      act(() => render(null, host!)); host!.remove(); host = null;
      stateRef = mountActive(whiteout());
      click('button[title="Duplicate"]');
      expect(stateRef.current.elements[1].color).toBe('#336699');
    });
  });

  describe('Clear page', () => {
    it('only renders the button on a page that has elements', () => {
      const dispatch = vi.fn<(action: SignToolAction) => void>();
      const state = testState({ elements: [textElement('el-1')] });

      host = mountWorkspace({
        state,
        dispatch,
        props: { numPages: 2, pageSizes: [pageSize, pageSize] }
      });

      // SIGN-43: Rotate is on every page; Clear page only where there is work.
      const headers = host.querySelectorAll('[data-editor-page-header]');
      expect(headers[0].querySelectorAll('button')).toHaveLength(2);
      expect(headers[1].querySelectorAll('button')).toHaveLength(1);
    });

    it('keeps Rotate disabled for a page whose size is not measured yet', () => {
      const dispatch = vi.fn<(action: SignToolAction) => void>();
      host = mountWorkspace({ state: testState(), dispatch, props: { numPages: 2, pageSizes: [pageSize] } });
      const rotates = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-editor-page-header]')).map((h) => h.querySelector<HTMLButtonElement>('button')!);
      expect(rotates[0].disabled).toBe(false);
      expect(rotates[1].disabled).toBe(true);
      act(() => { rotates[1].dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'ROTATE_PAGE' }));
    });

    it('dispatches ROTATE_PAGE with the displayed geometry of that page', () => {
      const dispatch = vi.fn<(action: SignToolAction) => void>();
      const setAnnouncement = vi.fn();
      host = mountWorkspace({
        state: testState({ pageTurns: { 1: 1 } }),
        dispatch,
        props: { numPages: 2, pageSizes: [pageSize, pageSize], setAnnouncement },
      });

      const rotate = host.querySelectorAll<HTMLButtonElement>('[data-editor-page-header]')[1].querySelector('button');
      act(() => {
        required(rotate, 'rotate button').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });

      expect(dispatch).toHaveBeenCalledWith({
        type: 'ROTATE_PAGE',
        payload: { pageIndex: 1, geometry: turnGeometry(pageSize, 1), textWidths: {}, description: 'Rotated page 2' },
      });
      expect(setAnnouncement).toHaveBeenCalledWith('Page 2 turned.');
    });

    it('dispatches CLEAR_PAGE and logs an undoable action for that page only', () => {
      const dispatch = vi.fn<(action: SignToolAction) => void>();
      const logAction = vi.fn();
      const setAnnouncement = vi.fn();
      const state = testState({
        elements: [textElement('el-1'), rectangleElement('el-2', { pageIndex: 1 })],
      });

      host = mountWorkspace({
        state,
        dispatch,
        props: {
          numPages: 2,
          pageSizes: [pageSize, pageSize],
          logAction,
          setAnnouncement
        }
      });

      const button = required(host.querySelector<HTMLButtonElement>('[data-editor-page-header] button:last-of-type'), 'clear page button');
      act(() => {
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });

      expect(dispatch).toHaveBeenCalledWith({ type: 'CLEAR_PAGE', payload: 0 });
      expect(logAction).toHaveBeenCalledWith(
        'delete',
        'CLEAR_PAGE',
        0,
        expect.any(String),
        [{ element: state.elements[0], index: 0 }]
      );
      expect(setAnnouncement).toHaveBeenCalledWith('Cleared page 1.');
    });
  });

  // MOBI-30: `onClick={deactivateAll}` alone only ever fires from a
  // browser-synthesised click, which a real iPhone can suppress on a tap
  // that jitters (see tapOutsideDeselect.ts's own docstring). These drive
  // the touchstart/touchend pair the pages-container div now also listens
  // for, in place of the click that a real device may never deliver.
  describe('Touch tap outside deselect (MOBI-30)', () => {
    function touchPoint(clientX: number, clientY: number, identifier = 1): Touch {
      // jsdom's TouchEvent does not validate/coerce Touch objects (confirmed
      // against jsdom 30 - see useDraggableElement.tap.test.tsx), so a plain
      // point literal carrying only the fields this module reads is enough.
      return { clientX, clientY, identifier } as Touch;
    }

    function dispatchTouchStart(target: Element, touches: Touch[]) {
      act(() => {
        target.dispatchEvent(
          new TouchEvent('touchstart', { touches, changedTouches: touches, bubbles: true, cancelable: true })
        );
      });
    }

    function dispatchTouchEnd(target: Element, remainingTouches: Touch[], endedTouch: Touch) {
      act(() => {
        target.dispatchEvent(
          new TouchEvent('touchend', {
            touches: remainingTouches,
            changedTouches: [endedTouch],
            bubbles: true,
            cancelable: true,
          })
        );
      });
    }

    // A touchend some other handler already called preventDefault() on before it bubbled
    // here (e.g. fill mode's tap-to-place, useFillTap) - preventDefault() just sets a flag
    // on the event object, so calling it before dispatch is enough to reproduce that.
    function dispatchTouchEndPrevented(target: Element, remainingTouches: Touch[], endedTouch: Touch) {
      act(() => {
        const event = new TouchEvent('touchend', {
          touches: remainingTouches,
          changedTouches: [endedTouch],
          bubbles: true,
          cancelable: true,
        });
        event.preventDefault();
        target.dispatchEvent(event);
      });
    }

    function pagesContainer(host: HTMLDivElement): HTMLDivElement {
      return required(host.querySelector('[data-editor-page-card]')?.parentElement as HTMLDivElement | null, 'pages container');
    }

    it('deselects on a stationary touch tap on blank page area', () => {
      const dispatch = vi.fn<(action: SignToolAction) => void>();
      const state = testState({ elements: [textElement('el-1')], activeElementId: 'el-1' });
      host = mountWorkspace({ state, dispatch });

      const container = pagesContainer(host);
      const point = touchPoint(50, 60);
      dispatchTouchStart(container, [point]);
      dispatchTouchEnd(container, [], point);

      expect(dispatch).toHaveBeenCalledWith({ type: 'SET_ACTIVE_ELEMENT_ID', payload: null });
    });

    it('does not deselect a touchend another handler already preventDefault()ed (e.g. fill mode tap-to-place)', () => {
      const dispatch = vi.fn<(action: SignToolAction) => void>();
      const state = testState({ elements: [textElement('el-1')], activeElementId: 'el-1' });
      host = mountWorkspace({ state, dispatch });

      const container = pagesContainer(host);
      const point = touchPoint(50, 60);
      dispatchTouchStart(container, [point]);
      dispatchTouchEndPrevented(container, [], point);

      expect(dispatch).not.toHaveBeenCalledWith({ type: 'SET_ACTIVE_ELEMENT_ID', payload: null });
    });

    it('still deselects when the finger jitters a few px before release (within slop)', () => {
      const dispatch = vi.fn<(action: SignToolAction) => void>();
      const state = testState({ elements: [textElement('el-1')], activeElementId: 'el-1' });
      host = mountWorkspace({ state, dispatch });

      const container = pagesContainer(host);
      dispatchTouchStart(container, [touchPoint(50, 60)]);
      // 6 CSS px of jitter, well under the 16 screen-pt default slop.
      dispatchTouchEnd(container, [], touchPoint(56, 60));

      expect(dispatch).toHaveBeenCalledWith({ type: 'SET_ACTIVE_ELEMENT_ID', payload: null });
    });

    it('does not deselect a one-finger scroll-pan past the slop', () => {
      const dispatch = vi.fn<(action: SignToolAction) => void>();
      const state = testState({ elements: [textElement('el-1')], activeElementId: 'el-1' });
      host = mountWorkspace({ state, dispatch });

      const container = pagesContainer(host);
      dispatchTouchStart(container, [touchPoint(50, 60)]);
      // An 80px pan is a scroll, not a tap.
      dispatchTouchEnd(container, [], touchPoint(50, 140));

      expect(dispatch).not.toHaveBeenCalledWith({ type: 'SET_ACTIVE_ELEMENT_ID', payload: null });
    });

    it('does not deselect once a second touch joined (a pinch)', () => {
      const dispatch = vi.fn<(action: SignToolAction) => void>();
      const state = testState({ elements: [textElement('el-1')], activeElementId: 'el-1' });
      host = mountWorkspace({ state, dispatch });

      const container = pagesContainer(host);
      const first = touchPoint(50, 60, 1);
      const second = touchPoint(90, 100, 2);
      dispatchTouchStart(container, [first]);
      dispatchTouchStart(container, [first, second]);
      // Both fingers lift with no net movement on the tracked touch.
      dispatchTouchEnd(container, [second], first);
      dispatchTouchEnd(container, [], second);

      expect(dispatch).not.toHaveBeenCalledWith({ type: 'SET_ACTIVE_ELEMENT_ID', payload: null });
    });

    it('does nothing while a tool is armed - the overlay gesture owns that tap', () => {
      const dispatch = vi.fn<(action: SignToolAction) => void>();
      const state = testState({ elements: [textElement('el-1')], activeElementId: 'el-1', selectedTool: 'text' });
      host = mountWorkspace({ state, dispatch });

      const container = pagesContainer(host);
      const point = touchPoint(50, 60);
      dispatchTouchStart(container, [point]);
      dispatchTouchEnd(container, [], point);

      expect(dispatch).not.toHaveBeenCalledWith({ type: 'SET_ACTIVE_ELEMENT_ID', payload: null });
    });

    it('does not deselect a tap that lands on an existing element', () => {
      const dispatch = vi.fn<(action: SignToolAction) => void>();
      const state = testState({
        elements: [textElement('el-1', { left: 10, top: 10 })],
        activeElementId: 'el-1',
      });
      host = mountWorkspace({ state, dispatch });

      const element = required(host.querySelector<HTMLElement>('[data-editor-element]'), 'element');
      const point = touchPoint(50, 60);
      dispatchTouchStart(element, [point]);
      dispatchTouchEnd(element, [], point);

      expect(dispatch).not.toHaveBeenCalledWith({ type: 'SET_ACTIVE_ELEMENT_ID', payload: null });
    });

    it('blurs a focused textarea so the keyboard goes down with the tap deselect', () => {
      const dispatch = vi.fn<(action: SignToolAction) => void>();
      const state = testState({ elements: [textElement('el-1')], activeElementId: 'el-1' });
      host = mountWorkspace({ state, dispatch });

      const textarea = document.createElement('textarea');
      host.appendChild(textarea);
      textarea.focus();
      expect(document.activeElement).toBe(textarea);

      const container = pagesContainer(host);
      const point = touchPoint(50, 60);
      dispatchTouchStart(container, [point]);
      dispatchTouchEnd(container, [], point);

      expect(document.activeElement).not.toBe(textarea);
    });
  });

  // UNDO-04: proves the wiring in `updateElement`/`editSession` (PdfWorkspace.tsx)
  // through the real reducer, rather than just the unit tests on
  // createUpdateEntry/pushCommand in isolation.
  describe('Update history (UNDO-04)', () => {
    it('folds several keystrokes in one edit session into a single history entry with a group', () => {
      const stateRef: { current: SignToolState } = { current: testState() };
      const initialState = testState({
        elements: [textElement('text-1', { left: 20, top: 20, text: 'a' })],
        activeElementId: 'text-1',
        editingElementId: 'text-1',
      });

      host = mountStatefulWorkspace({ initialState, stateRef });

      const textarea = required(host.querySelector<HTMLTextAreaElement>('textarea[data-editor-text-input]'), 'text editor');

      act(() => {
        textarea.value = 'ab';
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      });
      act(() => {
        textarea.value = 'abc';
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      });
      act(() => {
        textarea.value = 'abcd';
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      });

      expect(stateRef.current.actionHistory).toHaveLength(1);
      const [entry] = stateRef.current.actionHistory;
      if (entry.operation !== 'update') throw new Error('Expected an update entry');
      expect(entry.type).toBe('EDIT_TEXT');
      expect(entry.group).toBeTruthy();
    });

    it('a new edit session on the same element logs a second entry with a different group', () => {
      const stateRef: { current: SignToolState } = { current: testState() };
      const initialState = testState({
        elements: [textElement('text-1', { left: 20, top: 20, text: 'a' })],
        activeElementId: 'text-1',
        editingElementId: 'text-1',
      });

      host = mountStatefulWorkspace({ initialState, stateRef });

      const textarea = required(host.querySelector<HTMLTextAreaElement>('textarea[data-editor-text-input]'), 'text editor');
      act(() => {
        textarea.value = 'ab';
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      });

      expect(stateRef.current.actionHistory).toHaveLength(1);
      const [firstEntry] = stateRef.current.actionHistory;
      if (firstEntry.operation !== 'update') throw new Error('Expected an update entry');
      expect(firstEntry.group).toBeTruthy();

      // Ends the session the same way a real deselect does: a click on blank
      // page area (PdfWorkspace's `deactivateAll`, wired to the pages
      // container's onClick).
      const container = required(host.querySelector('[data-editor-page-card]')?.parentElement as HTMLDivElement | null, 'pages container');
      act(() => {
        container.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(stateRef.current.editingElementId).toBeNull();

      // Reopens it the same way a real double-click does (TextNode's
      // onDblClick -> DraggableWrapper's onBeginEdit), so PdfWorkspace's
      // `editSession` memo (keyed on editingElementId) recomputes.
      const display = required(host.querySelector<HTMLElement>('[data-editor-text-display]'), 'text display');
      act(() => {
        display.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });
      expect(stateRef.current.editingElementId).toBe('text-1');

      const textareaAgain = required(host.querySelector<HTMLTextAreaElement>('textarea[data-editor-text-input]'), 'text editor (second session)');
      act(() => {
        textareaAgain.value = 'abx';
        textareaAgain.dispatchEvent(new Event('input', { bubbles: true }));
      });

      expect(stateRef.current.actionHistory).toHaveLength(2);
      const [secondEntry] = stateRef.current.actionHistory;
      if (secondEntry.operation !== 'update') throw new Error('Expected an update entry');
      expect(secondEntry.group).toBeTruthy();
      expect(secondEntry.group).not.toBe(firstEntry.group);
    });

    it('a position change on an element that is not being edited logs an ungrouped MOVE_ELEMENT entry', () => {
      const stateRef: { current: SignToolState } = { current: testState() };
      const initialState = testState({
        elements: [rectangleElement('rect-1', { left: 20, top: 20, width: 10, height: 10, color: '#1463ff', strokeWidth: 2 })],
        activeElementId: 'rect-1',
        editingElementId: null,
      });

      host = mountStatefulWorkspace({ initialState, stateRef });

      const element = required(host.querySelector<HTMLElement>('[data-editor-element]'), 'element');
      const pageWrapper = required(host.querySelector<HTMLDivElement>('[data-sign-page-surface]'), 'page wrapper');
      pageWrapper.getBoundingClientRect = () => rect(0, 0, 1000, 1000);

      act(() => {
        element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 300, clientY: 300 }));
      });
      act(() => {
        window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 400, clientY: 400 }));
      });
      act(() => {
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 400, clientY: 400 }));
      });

      expect(stateRef.current.actionHistory).toHaveLength(1);
      const [entry] = stateRef.current.actionHistory;
      if (entry.operation !== 'update') throw new Error('Expected an update entry');
      expect(entry.type).toBe('MOVE_ELEMENT');
      expect(entry.group).toBeUndefined();
    });

    // SIGN-39: picking a font from ElementToolbar's font menu is the one
    // shared choke point (`updateElement` in PdfWorkspace.tsx) every font-pick
    // UX goes through - proves the wiring end to end, through the real
    // reducer, rather than only combPlacement.test.ts's unit tests on
    // topKeepingInkCentre in isolation.
    it('re-tops a text element on a font change, and undo restores the exact top', () => {
      // The desktop popover path (`[data-font-name]`), not the phone sheet:
      // the test screen is a desktop with a fine pointer.
      setScreen({ pointer: 'fine', hover: 'hover' });

      const stateRef: { current: SignToolState } = { current: testState() };
      const dispatchRef: { current: (action: SignToolAction) => void } = { current: () => {} };
      const initialTop = 20;
      const initialState = testState({
        elements: [textElement('text-1', {
          left: 20, top: initialTop, text: '0123456789', fontFamily: 'Arimo', fontSize: 16,
        })],
        activeElementId: 'text-1',
      });

      host = mountStatefulWorkspace({ initialState, stateRef, dispatchRef });

      const element = required(host.querySelector<HTMLElement>('[data-editor-element]'), 'element');
      act(() => {
        required(element.querySelector<HTMLButtonElement>('button[title^="Font:"]'), 'font trigger').click();
      });
      act(() => {
        required(document.body.querySelector<HTMLButtonElement>('[data-font-name="Caveat"]'), 'Caveat option').click();
      });

      const updated = stateRef.current.elements.find((e) => e.id === 'text-1') as TextElement;
      expect(updated.fontFamily).toBe('Caveat');
      const expectedTop = topKeepingInkCentre(initialTop, {
        fontSize: 16,
        pageHeightPoints: pageSize.height,
        fromFamily: 'Arimo',
        toFamily: 'Caveat',
        text: '0123456789',
      });
      expect(updated.top).toBeCloseTo(expectedTop, 9);
      // Caveat's digit ink sits lower in its em box than Arimo's (SIGN-38's
      // doc on figureCentreEm), so this is not a no-op: the top actually moves.
      expect(updated.top).not.toBeCloseTo(initialTop, 3);

      act(() => { dispatchRef.current({ type: 'UNDO' }); });

      const reverted = stateRef.current.elements.find((e) => e.id === 'text-1') as TextElement;
      expect(reverted.fontFamily).toBe('Arimo');
      expect(reverted.top).toBe(initialTop);

    });
  });
});

// SIGN-45: Text places once then disarms, in fill mode too (a slot commit is a placement).
describe('PdfWorkspace fill mode: a committed slot is one placement', () => {
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    if (host) { act(() => { render(null, host!); }); document.body.removeChild(host); host = null; }
  });

  function mountFillWorkspace(state: SignToolState, dispatch: (a: SignToolAction) => void) {
    host = mount(
      <FillContext.Provider value={{ ...FILL_OFF, enabled: true, freeAt: { pageIndex: 0, x: 100, y: 100 } as any }}>
        {workspaceTree({ state, dispatch })}
      </FillContext.Provider>,
    );
  }

  function typeAndLeave(text: string) {
    const input = required(host!.querySelector<HTMLInputElement>('input[data-fill-input]'), 'the free slot input');
    act(() => { input.focus(); });
    act(() => { input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })); });
    act(() => { input.blur(); });
  }

  it('dispatches DISARM_TOOL after the commit when Text is armed', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    mountFillWorkspace(testState({ selectedTool: 'text' }), dispatch);
    typeAndLeave('Jane');
    const types = dispatch.mock.calls.map(([a]) => a.type);
    expect(types).toContain('ADD_ELEMENT');
    expect(types.indexOf('DISARM_TOOL')).toBeGreaterThan(types.indexOf('ADD_ELEMENT'));
  });

  it('does not disarm when nothing is armed (a keyboard fill)', () => {
    const dispatch = vi.fn<(action: SignToolAction) => void>();
    mountFillWorkspace(testState({ selectedTool: null }), dispatch);
    typeAndLeave('Jane');
    const types = dispatch.mock.calls.map(([a]) => a.type);
    expect(types).toContain('ADD_ELEMENT');
    expect(types).not.toContain('DISARM_TOOL');
  });

  it('a locked Text stays armed through the reducer', () => {
    const locked = reducer(testState({ selectedTool: 'text', toolLocked: true }), { type: 'DISARM_TOOL' });
    expect(locked.selectedTool).toBe('text');
  });
});

// PDK-208: autosave, the export and the hand-offs all read the document's elements. Text that
// only lived in the field's own input until it was left was missing from every one of them.
describe('PdfWorkspace fill mode: typing in a field reaches the document at once (PDK-208)', () => {
  const nameField = { pageIndex: 0, left: 10, top: 20, width: 40, height: 4 };
  const cityField = { pageIndex: 0, left: 10, top: 40, width: 40, height: 4 };
  const slotSelector = (top: number) => `input[data-fill-key="slot:0:10.00:${top.toFixed(2)}"]`;
  let host: HTMLDivElement | null = null;
  let stateRef: { current: SignToolState };
  let dispatchRef: { current: (action: SignToolAction) => void };
  afterEach(() => {
    if (host) { act(() => { render(null, host!); }); document.body.removeChild(host); host = null; }
  });

  function mountForm(initial: Partial<SignToolState> = {}) {
    stateRef = { current: testState() };
    dispatchRef = { current: () => {} };
    host = mount(
      <FillContext.Provider value={{ ...FILL_OFF, enabled: true }}>
        <StatefulWorkspace
          initialState={testState(initial)}
          stateRef={stateRef}
          dispatchRef={dispatchRef}
          props={{ formRegions: { detection: 'done', combs: [], checkboxes: [], cells: [nameField, cityField], pageDirections: [] } }}
        />
      </FillContext.Provider>,
    );
  }
  const slot = (top = 20) => required(host!.querySelector<HTMLInputElement>(slotSelector(top)), `the empty field at ${top}`);
  const type = (input: HTMLInputElement, text: string) => act(() => {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const enter = (top = 20) => { const input = slot(top); act(() => { input.focus(); }); return input; };
  const texts = () => stateRef.current.elements.map((el) => (el as TextElement).text);

  it('has the text while the person is still in the field, trimmed, and follows every letter', () => {
    mountForm();
    const input = enter();
    type(input, 'A');
    expect(texts()).toEqual(['A']);
    const revision = stateRef.current.documentRevision;
    type(input, 'Ann ');
    expect(texts()).toEqual(['Ann']);
    expect(stateRef.current.documentRevision).toBeGreaterThan(revision);
    type(input, 'Ann Lee');
    expect(texts()).toEqual(['Ann Lee']);
  });

  it('keeps the same input focused through the first letter, emptying and typing again (the iPhone keyboard)', () => {
    mountForm();
    const input = enter();
    for (const [typed, saved] of [['A', ['A']], ['', []], ['Bo', ['Bo']]] as const) {
      type(input, typed);
      expect(texts()).toEqual(saved);
      expect(slot()).toBe(input);
      expect(document.activeElement).toBe(input);
      // Drawn once: the field's own input, never a second copy of the text beside it.
      expect(host!.querySelectorAll('[data-editor-element]')).toHaveLength(0);
    }
  });

  it('leaving the field adds nothing: one element, the one that was being typed', () => {
    mountForm();
    const input = enter();
    type(input, 'Ann');
    const [typed] = stateRef.current.elements;
    act(() => { input.blur(); });
    expect(stateRef.current.elements).toEqual([typed]);
    expect(host!.querySelectorAll('[data-editor-element]')).toHaveLength(1);
    expect(host!.querySelector(slotSelector(20))).toBeNull();
  });

  it('leaving the field right after the last letter, before any render, adds nothing either', () => {
    mountForm();
    const input = enter();
    act(() => {
      input.value = 'Ann';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.blur();
    });
    expect(texts()).toEqual(['Ann']);
  });

  // A browser can say "blur" twice for one leaving: when the window loses focus, and when the input goes.
  it('being told twice that the field was left adds nothing', () => {
    mountForm();
    const input = enter();
    type(input, 'Ann');
    const left = () => { for (const name of ['blur', 'focusout']) input.dispatchEvent(new FocusEvent(name, { bubbles: name === 'focusout' })); };
    act(() => { left(); left(); });
    expect(host!.querySelector(slotSelector(20))).toBeNull(); // it was left: the placed text is in its place
    act(left);
    expect(texts()).toEqual(['Ann']);
  });

  it('emptying the field leaves nothing behind, not even an Undo step', () => {
    mountForm();
    const input = enter();
    type(input, 'Ann');
    type(input, '  ');
    act(() => { input.blur(); });
    expect(stateRef.current.elements).toEqual([]);
    expect(stateRef.current.actionHistory).toEqual([]);
    expect(slot()).toBe(input);
  });

  it('is one Undo step per field, and Redo brings the whole text back', () => {
    mountForm();
    const name = enter(20);
    for (const typed of ['A', 'An', 'Ann']) type(name, typed);
    const city = enter(40);
    for (const typed of ['R', 'Rome']) type(city, typed);
    act(() => { city.blur(); });
    expect(stateRef.current.actionHistory).toHaveLength(2);

    act(() => { dispatchRef.current({ type: 'UNDO' }); });
    expect(texts()).toEqual(['Ann']);
    act(() => { dispatchRef.current({ type: 'UNDO' }); });
    expect(texts()).toEqual([]);
    act(() => { dispatchRef.current({ type: 'REDO' }); });
    act(() => { dispatchRef.current({ type: 'REDO' }); });
    expect(texts()).toEqual(['Ann', 'Rome']);
  });

  // Every document-changing action drops a file prepared for Share, so leaving must not be one.
  it('leaving the first field of a new document is not another edit, its size is the document\'s from the first letter', () => {
    mountForm();
    const input = enter();
    type(input, 'Ann');
    const [typed] = stateRef.current.elements as TextElement[];
    expect(stateRef.current.carried.fontSize).toBe(typed.fontSize);
    const revision = stateRef.current.documentRevision;
    act(() => { input.blur(); });
    expect(stateRef.current.documentRevision).toBe(revision);
    expect(stateRef.current.carried.fontSize).toBe(typed.fontSize);
  });

  it('a first field emptied again leaves its size to the next one', () => {
    mountForm();
    const input = enter();
    type(input, 'A');
    type(input, '');
    act(() => { input.blur(); });
    expect(stateRef.current.carried.fontSize).toBeUndefined();
    type(enter(40), 'Rome');
    const [city] = stateRef.current.elements as TextElement[];
    expect(city.fontSize).toBeGreaterThan(0);
    expect(stateRef.current.carried.fontSize).toBe(city.fontSize);
  });

  it('so does a first field undone while it is still being typed in', () => {
    mountForm();
    const input = enter();
    type(input, 'Ann');
    act(() => { dispatchRef.current({ type: 'UNDO' }); });
    expect(stateRef.current.carried.fontSize).toBeUndefined();
    act(() => { input.blur(); });
    expect(stateRef.current.carried.fontSize).toBeUndefined();
  });

  it('an Undo that arrives while the field still has focus empties it, and leaving does not bring the text back', () => {
    mountForm();
    const input = enter();
    type(input, 'Ann');
    act(() => { dispatchRef.current({ type: 'UNDO' }); });
    expect(texts()).toEqual([]);
    expect(input.value).toBe('');
    act(() => { input.blur(); });
    expect(texts()).toEqual([]);
  });

  // The field is one more text box: what its typing decides stays with the document exactly as
  // "typing a script switch remembers both the resolved font and the detected direction" above
  // pins for a placed one. Caveat is Latin only, so Hebrew forces a real font switch.
  describe('what the typing decides stays with the document, as in a text box', () => {
    const hebrewIn = (carried: SignToolState['carried']) => {
      mountForm({ carried });
      const input = enter();
      type(input, 'ש');
      type(input, 'שלום');
      return input;
    };

    it('Hebrew typed in a field is the direction the next free text box starts in', () => {
      hebrewIn({ fontSize: 12 });
      expect(stateRef.current.carried.direction).toBe('rtl');
      expect(stateRef.current.appStyle).toEqual({}); // the form's language, never the person's
    });

    it('a font the typing switched to is the field\'s own and the document\'s, not the app\'s', () => {
      hebrewIn({ fontSize: 12, font: 'Caveat' });
      const [field] = stateRef.current.elements as TextElement[];
      expect(field.fontFamily).toBe('Gveret Levin');
      expect(stateRef.current.carried.font).toBe('Gveret Levin');
      expect(stateRef.current.appStyle).toEqual({});
    });

    it('digits and dates leave the direction as it was', () => {
      mountForm({ carried: { fontSize: 12 } });
      const input = enter();
      for (const typed of ['1', '12/03/2026', '052-1234567']) type(input, typed);
      expect(stateRef.current.carried).toEqual({ fontSize: 12 });
      act(() => { input.blur(); });
      act(() => { dispatchRef.current({ type: 'SET_CARRIED', payload: { direction: 'rtl' } }); });
      type(enter(40), '17');
      expect(stateRef.current.carried.direction).toBe('rtl');
    });

    it('nothing jumps: the text keeps the side and the place it was typed at, before and after leaving', () => {
      const input = hebrewIn({ fontSize: 12, font: 'Caveat' });
      const [typed] = stateRef.current.elements as TextElement[];
      const drawn = textElementLayout(typed);
      expect(input.dir).toBe(drawn.direction);
      expect(input.style.left).toBe((drawn.box as { left: string }).left); // on a field a box keeps its left edge
      act(() => { input.blur(); });
      expect(stateRef.current.elements).toEqual([typed]);
    });
  });

  it('leaving a field whose text is already in the document does not count as another edit', () => {
    mountForm({ carried: { fontSize: 12 } });
    const input = enter();
    type(input, 'Ann');
    const revision = stateRef.current.documentRevision;
    act(() => { input.blur(); });
    expect(stateRef.current.documentRevision).toBe(revision); // a file already prepared stays valid
  });
});

// PDK-208: the export draws elements in the order they were made; the page has to look the same while
// its text stays in reading order. That it really paints so is fill-mode-geometry.spec.js's to show.
it('PdfWorkspace fill mode: a whiteout goes a layer above the text it was drawn over, and nothing moves in the DOM (PDK-208)', () => {
  const elements = [
    textElement('low', { top: 40, text: 'Lee' }), textElement('high', { top: 20, text: 'Ann' }),
    { id: 'cover', type: 'whiteout', pageIndex: 0, left: 0, top: 19, width: 30, height: 4, color: '#ffffff' } as const,
  ];
  const host = mount(
    <FillContext.Provider value={{ ...FILL_OFF, enabled: true }}>{workspaceTree({ state: testState({ elements }) })}</FillContext.Provider>,
  );
  const drawn = [...host.querySelectorAll<HTMLElement>('[data-editor-element]')];
  expect(drawn.map((el) => [el.dataset.editorElementId, el.style.getPropertyValue('--element-layer')]))
    .toEqual([['cover', '2'], ['high', '1'], ['low', '1']]);
  act(() => { render(null, host); });
  host.remove();
});

// PDK-208: which presses on the page are taps. Real drag and resize hooks, the real reducer and the
// real gesture controller; only the page's size is given, 600 x 800, so 1% is 6px across, 8px down.
describe('PdfWorkspace fill mode: a drag is not a tap, and an armed tool places every time (PDK-208)', () => {
  const tickBox = { pageIndex: 0, left: 10, top: 10, width: 4, height: 3 };
  const inBox = { x: 72, y: 92 };
  let host: HTMLDivElement | null = null;
  let stateRef: { current: SignToolState };
  let dispatchRef: { current: (action: SignToolAction) => void };
  // How long a press is held is part of what it means, so the clock is the test's own.
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterEach(() => {
    vi.useRealTimers();
    if (host) { act(() => { render(null, host!); }); document.body.removeChild(host); host = null; }
  });

  function mountPage(initial: Partial<SignToolState> = {}) {
    stateRef = { current: testState() };
    dispatchRef = { current: () => {} };
    host = mount(
      <FillContext.Provider value={{ ...FILL_OFF, enabled: true }}>
        <StatefulWorkspace
          initialState={testState(initial)}
          stateRef={stateRef}
          dispatchRef={dispatchRef}
          props={{ formRegions: { detection: 'done', combs: [], checkboxes: [tickBox], cells: [], pageDirections: [] } }}
        />
      </FillContext.Provider>,
    );
    for (const selector of ['[data-page-overlay]', '[data-page-wrapper]']) {
      required(host.querySelector(selector), selector).getBoundingClientRect = () => rect(0, 0, 600, 800);
    }
  }
  const overlay = () => required(host!.querySelector<HTMLElement>('[data-page-overlay]'), 'the page overlay');
  const tick = () => required(host!.querySelector<HTMLElement>('[data-editor-mark]'), 'the tick');
  const at = (x: number, y: number) => ({ bubbles: true, cancelable: true, clientX: x, clientY: y });

  /** A mouse press on `target`, moved by `dx`, released, and the click the browser then sends. A quick one unless held. */
  function mousePress(target: Element, { x, y }: { x: number; y: number }, dx = 0, heldMs = 100) {
    act(() => { target.dispatchEvent(new MouseEvent('mousedown', at(x, y))); });
    if (dx) act(() => { window.dispatchEvent(new MouseEvent('mousemove', at(x + dx, y))); });
    vi.setSystemTime(Date.now() + heldMs);
    act(() => { window.dispatchEvent(new MouseEvent('mouseup', at(x + dx, y))); });
    act(() => { (target.isConnected ? target : overlay()).dispatchEvent(new MouseEvent('click', at(x + dx, y))); });
  }
  /** The same with a finger. No click follows: the element's own touchstart keeps the touch. */
  function fingerPress(target: Element, { x, y }: { x: number; y: number }, dx = 0) {
    const touch = (type: string, tx: number, down: boolean) => {
      const point = { identifier: 1, clientX: tx, clientY: y };
      const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: down ? [point] : [], changedTouches: [point] });
      act(() => { (target.isConnected ? target : overlay()).dispatchEvent(event); });
    };
    touch('touchstart', x, true);
    if (dx) touch('touchmove', x + dx, true);
    touch('touchend', x + dx, false);
  }
  const placeTick = () => {
    mousePress(overlay(), inBox);
    expect(stateRef.current.elements).toHaveLength(1);
    return stateRef.current.elements[0] as MarkElement;
  };
  const marksNow = () => stateRef.current.elements as MarkElement[];

  it('Space on a focused tick box leaves the armed tool armed: it placed nothing (PDK-122)', () => {
    mountPage({ selectedTool: 'text' });
    const stop = required(host!.querySelector<HTMLElement>('[role="checkbox"]'), 'the tick box stop');
    for (const count of [1, 0]) {
      act(() => { stop.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })); });
      expect(marksNow()).toHaveLength(count);
      expect(stateRef.current.selectedTool).toBe('text');
    }
  });

  it('Space on a focused tick box ticks it and clears it, and selects nothing (PDK-122)', () => {
    mountPage();
    const stop = () => required(host!.querySelector<HTMLElement>('[role="checkbox"]'), 'the tick box stop');
    const space = () => act(() => { stop().dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })); });
    act(() => { stop().focus(); });

    space();
    expect(marksNow()).toHaveLength(1);
    expect(stop().getAttribute('aria-checked')).toBe('true');
    expect(stateRef.current.activeElementId).toBeNull();
    expect(document.activeElement).toBe(stop());
    expect(required(tick().querySelector('[data-editor-actions]'), 'the options bar').hasAttribute('inert')).toBe(true);

    space();
    expect(marksNow()).toHaveLength(0);
    expect(stop().getAttribute('aria-checked')).toBe('false');
  });

  for (const [name, press, distances] of [['mouse', mousePress, [4, 6, 12, 30]], ['finger', fingerPress, [12, 30]]] as const) {
    it.each(distances)(`a tick moved %ipx with a ${name} is the same tick, moved`, (dx) => {
      mountPage();
      const placed = placeTick();
      press(tick(), inBox, dx);
      expect(marksNow().map((mark) => mark.id)).toEqual([placed.id]);
      expect(marksNow()[0].left).toBeCloseTo(placed.left + dx / 6);
    });

    it(`a tick resized with a ${name} is the same tick, resized`, () => {
      mountPage();
      const placed = placeTick();
      press(required(tick().querySelector('[data-editor-resizer]'), 'a resize handle'), { x: 84, y: 104 }, 12);
      expect(marksNow().map((mark) => mark.id)).toEqual([placed.id]);
      expect(marksNow()[0].width).not.toBe(placed.width);
    });

    it(`a plain ${name} press on a ticked box still unticks it`, () => {
      mountPage();
      placeTick();
      press(tick(), inBox);
      expect(marksNow()).toEqual([]);
    });
  }

  it.each([1, 2, 3])('a plain mouse click that wobbles %ipx on a ticked box still unticks it', (dx) => {
    mountPage();
    placeTick();
    mousePress(tick(), inBox, dx);
    expect(marksNow()).toEqual([]);
  });

  it.each([1, 2, 3])('a tick nudged %ipx with the mouse held down, as a person does it, is the same tick, moved', (dx) => {
    mountPage();
    const placed = placeTick();
    mousePress(tick(), inBox, dx, 600);
    expect(marksNow().map((mark) => mark.id)).toEqual([placed.id]);
    expect(marksNow()[0].left).toBeCloseTo(placed.left + dx / 6);
  });

  it('a mouse resize of 1px is a resize, however quick', () => {
    mountPage();
    const placed = placeTick();
    mousePress(required(tick().querySelector('[data-editor-resizer]'), 'a resize handle'), { x: 84, y: 104 }, 1);
    expect(marksNow().map((mark) => mark.id)).toEqual([placed.id]);
    expect(marksNow()[0].width).not.toBe(placed.width);
  });

  it('a locked Mark nudged in its box is kept too', () => {
    mountPage({ selectedTool: 'symbol', toolLocked: true });
    const placed = placeTick();
    mousePress(tick(), inBox, 3, 600);
    expect(marksNow().map((mark) => mark.id)).toEqual([placed.id]);
  });

  const blankSpots = [{ x: 120, y: 400 }, { x: 300, y: 480 }, { x: 420, y: 560 }, { x: 180, y: 640 }];
  it.each(['date', 'symbol'] as const)('a locked %s places on every click, not every other one', (tool) => {
    mountPage({ selectedTool: tool, toolLocked: true });
    const counts = blankSpots.map((spot) => { mousePress(overlay(), spot); return stateRef.current.elements.length; });
    expect(counts).toEqual([1, 2, 3, 4]);
  });

  // One gesture that places each kind of mark: a click for the first two, a drag for the drawn ones.
  const clicked = [['date', 0], ['symbol', 0], ['whiteout', 90], ['ellipse', 90], ['rectangle', 90]] as const;
  const undo = () => act(() => { dispatchRef.current({ type: 'UNDO' }); });

  it.each([...clicked, ['line', 90], ['highlight', 90]] as const)('one Undo takes back a placed %s', (tool, dx) => {
    mountPage({ selectedTool: tool });
    mousePress(overlay(), blankSpots[0], dx);
    expect(stateRef.current.elements).toHaveLength(1);
    undo();
    expect(stateRef.current.elements).toEqual([]);
  });

  // A line is left out: its box is the whole page, and only its drawing takes the press.
  it.each(clicked)('one Undo puts a moved %s back, and leaves it on the page', (tool, dx) => {
    mountPage({ selectedTool: tool });
    mousePress(overlay(), blankSpots[0], dx);
    const placed = stateRef.current.elements;
    vi.setSystemTime(Date.now() + 1000);
    mousePress(required(host!.querySelector('[data-editor-element]'), 'the mark'), blankSpots[0], 60, 600);
    expect(stateRef.current.elements).not.toEqual(placed);
    undo();
    expect(stateRef.current.elements).toEqual(placed);
  });

  // docs/sign-next-gen.md section 1, regression 2: zooming in with two fingers moved or drew things.
  describe('two fingers zoom the page', () => {
    const points = (...xs: number[]) => xs.map((clientX, identifier) => ({ identifier, clientX, clientY: 400 }));
    const touch = (target: Element, type: string, down: ReturnType<typeof points>, changed = down) => act(() => {
      target.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: down, changedTouches: changed }));
    });
    /** Finger one lands and drags, finger two lands, finger one lifts: no move ever carries both. */
    const press = (target: Element) => {
      const [one] = points(120);
      touch(target, 'touchstart', [one]);
      touch(target, 'touchmove', [{ ...one, clientX: 150 }]);
      return { ...one, clientX: 150 };
    };
    const pinch = (target: Element) => {
      const one = press(target);
      const [, two] = points(120, 260);
      touch(overlay(), 'touchstart', [one, two], [two]);
      touch(overlay(), 'touchend', [two], [one]);
      touch(overlay(), 'touchend', [], [two]);
    };

    it('and never move the mark under the first one', () => {
      mountPage({ selectedTool: 'rectangle' });
      mousePress(overlay(), blankSpots[0], 90);
      const placed = stateRef.current.elements;
      const steps = stateRef.current.actionHistory.length;
      // Only a selected mark moves under a finger.
      act(() => { dispatchRef.current({ type: 'SET_ACTIVE_ELEMENT_ID', payload: placed[0].id }); });
      const shape = required(host!.querySelector<HTMLElement>('[data-editor-element]'), 'the shape');
      pinch(shape);
      expect(stateRef.current.elements).toEqual(placed);
      expect(stateRef.current.actionHistory).toHaveLength(steps);

      const one = press(shape);
      touch(shape, 'touchend', [], [one]);
      expect(stateRef.current.elements, 'one finger does move it').not.toEqual(placed);
    });

    it.each(['whiteout', 'line', 'ellipse', 'rectangle', 'highlight'] as const)('and draw nothing with %s armed', (tool) => {
      mountPage({ selectedTool: tool });
      pinch(overlay());
      expect(stateRef.current.elements).toEqual([]);
      expect(stateRef.current.actionHistory).toEqual([]);
      expect(stateRef.current.selectedTool).toBe(tool);
    });

    it('and draw nothing when both land at once', () => {
      mountPage({ selectedTool: 'whiteout' });
      const both = points(120, 260);
      touch(overlay(), 'touchstart', both);
      touch(overlay(), 'touchend', [], both);
      expect(stateRef.current.elements).toEqual([]);
    });
  });

  it('Mark pressed again and clicked elsewhere places a second mark, with the first still selected', () => {
    mountPage();
    for (const spot of blankSpots.slice(0, 2)) {
      act(() => { dispatchRef.current({ type: 'SET_TOOL', payload: 'symbol' }); });
      mousePress(overlay(), spot);
    }
    expect(stateRef.current.elements).toHaveLength(2);
  });

  it('with nothing armed, a click beside a selected mark only deselects it', () => {
    mountPage({ selectedTool: 'symbol' });
    mousePress(overlay(), blankSpots[0]);
    expect(stateRef.current.activeElementId).toBe(stateRef.current.elements[0].id);
    mousePress(overlay(), blankSpots[1]);
    expect(stateRef.current.elements).toHaveLength(1);
    expect(stateRef.current.activeElementId).toBeNull();
  });
});
