import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useRedactFinish, { type RedactFinishState } from './useRedactFinish.ts';
import { initialRedactStateFromPreferences } from '../lib/initialRedactState.ts';
import { redactReducer, type RedactAction, type RedactState } from '../state/redactState.ts';
import type { RedactElement } from '../lib/redactElements.ts';
import type { SaveStep } from '../lib/saveStep.ts';
import { DRIVE_TOKEN_KEY } from '#lib/handoff/driveSaveLink.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { sendToSink } from '#lib/telemetry/analyticsSink.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../../../test/support/beaconRecorder.ts';
import { resetUsageEventsForTests } from '#lib/telemetry/productAnalytics.ts';
import type { RedactDetails } from './useRedactDetails.ts';
import type { SavedFileCheckState } from './useSavedFileCheck.ts';

vi.mock('#lib/telemetry/analyticsSink.ts', { spy: true });

const box = (id: string, pageIndex: number): RedactElement => ({ id, pageIndex, type: 'blackout', left: 10, top: 10, width: 20, height: 20, color: '#000000' });
const deletion = (id: string, pageIndex: number): RedactElement => (
  { id, pageIndex, type: 'delete', left: 10, top: 10, width: 20, height: 20 } as unknown as RedactElement
);

function stateWith(elements: RedactElement[], patch: (state: RedactState) => RedactState = (state) => state): RedactState {
  const base = initialRedactStateFromPreferences();
  const withFile = redactReducer(base, {
    type: 'FILE_INITIALIZED', file: new File([new Uint8Array(0)], 'doc.pdf', { type: 'application/pdf' }), restored: false,
    elements, past: [], carried: undefined, details: {}, brush: base.tool.brush, activeColor: base.tool.activeColor,
    activeBlurStrength: base.tool.activeBlurStrength,
  } as RedactAction);
  return patch(redactReducer(redactReducer(withFile, { type: 'DOCUMENT_READY', pdfDocument: null as never, numPages: 3 }), { type: 'FILE_LOADED' }));
}

const withSave = (save: SaveStep) => (state: RedactState): RedactState => ({ ...state, save });
/** The person's next edit: what the document was saved as is about the last one. */
const edited = (state: RedactState): RedactState => ({ ...state, edits: { ...state.edits, documentRevision: state.edits.documentRevision + 1 } });

describe('useRedactFinish', () => {
  let root: HTMLElement;
  let latest: RedactFinishState;
  const handleDownloadPdf = vi.fn();
  const buildForDrive = vi.fn<() => Promise<null>>();

  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);
    handleDownloadPdf.mockClear();
    buildForDrive.mockClear();
  });
  afterEach(() => {
    act(() => render(null, root));
    root.remove();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  type Found = { check?: SavedFileCheckState; held?: RedactDetails['held'] };
  function mount(state: RedactState, outputFileName = 'redacted_doc.pdf', first: Found = {}) {
    function Probe({ current, found: { check = { status: 'idle' }, held = null } }: { current: RedactState; found: Found }) {
      latest = useRedactFinish({ state: current, handleDownloadPdf, buildForDrive, outputFileName, savedCheck: { state: check }, held });
      return null;
    }
    const show = (current: RedactState, found: Found = {}) => act(() => render(<Probe current={current} found={found} />, root));
    show(state, first);
    return show;
  }

  it('counts boxes apart from deletions', () => {
    mount(stateWith([box('a', 0), box('b', 0), box('c', 2), deletion('d', 1), deletion('e', 1)]));
    expect(latest.finishFacts).toMatchObject({ boxCount: 3, deletionCount: 2, pageCount: 3 });
  });

  it('names the output file while a file is open, and nothing before one', () => {
    mount(stateWith([]));
    expect(latest.finishFacts.fileName).toBe('redacted_doc.pdf');
    mount(initialRedactStateFromPreferences());
    expect(latest.finishFacts.fileName).toBe('');
  });

  it('reads the phase, saved name and size from state', () => {
    const blob = new Blob([new Uint8Array(1234)]);
    mount(stateWith([box('a', 0)], withSave({ at: 'saved', copy: { blob, name: 'saved_as.pdf' }, anyway: null })));
    expect(latest.finishFacts).toMatchObject({ phase: 'saved', fileName: 'saved_as.pdf', fileSize: 1234 });
  });

  it('says what the check could not read, and nothing when it read it all (PDK-251)', () => {
    const unread = { structure: true, unusedParts: false, coveredWords: [] };
    const done = (over: object) => ({ status: 'done', outcome: { traces: { saved: { attachments: [] } }, unread: null, ...over } }) as unknown as SavedFileCheckState;
    const show = mount(stateWith([box('a', 0)]), undefined, { check: done({ unread }) });
    expect(latest.finishFacts.unread).toEqual(unread);
    show(stateWith([box('a', 0)]), { check: done({}) });
    expect(latest.finishFacts.unread).toBeNull();
  });

  it('says which tool the copy waits for', () => {
    mount(stateWith([box('a', 0)], withSave({ at: 'saved', copy: { blob: new Blob(), name: 'x.pdf' }, anyway: null, waitsFor: 'sign' })));
    expect(latest.finishFacts.waitsFor).toBe('sign');
  });

  it('asks how it went only while the file just taken is the one on screen', () => {
    const saved = stateWith([box('a', 0)], withSave({ at: 'saved', copy: { blob: new Blob(), name: 'saved_as.pdf' }, anyway: null }));
    const show = mount(saved);
    expect(latest.askHow).toBe(false);
    act(() => recordAction('download'));
    expect(latest.askHow).toBe(true);
    show(stateWith([box('a', 0), box('b', 0)]));
    expect(latest.askHow).toBe(false);
    show(saved);
    expect(latest.askHow).toBe(true);
    // A copy that waits for the next tool was not taken.
    show(stateWith([box('a', 0)], withSave({ at: 'saved', copy: { blob: new Blob(), name: 'saved_as.pdf' }, anyway: null, waitsFor: 'sign' })));
    expect(latest.askHow).toBe(false);
  });

  it('has no file size before a save, and is ready with a box and empty without one', () => {
    mount(stateWith([box('a', 0)]));
    expect(latest.finishFacts).toMatchObject({ phase: 'ready', fileSize: null });
    mount(stateWith([]));
    expect(latest.finishFacts.phase).toBe('empty');
  });

  it('shows no strip until the toolbar Download, then confirms it once the save lands, and closes on request', () => {
    const element = box('a', 0);
    const saved = withSave({ at: 'saved', copy: { blob: new Blob(['x']), name: 'out.pdf' }, anyway: null });
    const show = mount(stateWith([element]));
    expect(latest.showStrip).toBe(false);
    expect(latest.downloadConfirmed).toBe(false);

    act(() => latest.handleToolbarDownload());
    expect(handleDownloadPdf).toHaveBeenCalledTimes(1);
    expect(latest.showStrip).toBe(false);

    show(stateWith([element], saved));
    expect(latest.showStrip).toBe(true);
    expect(latest.downloadConfirmed).toBe(true);

    show(stateWith([element], withSave({ at: 'making' })));
    expect(latest.finishFacts.phase).toBe('exporting');
    // PDK-185: the status line has the wait, as it does for a first save; the message is back with the new copy.
    expect(latest.showStrip).toBe(false);

    show(stateWith([element], saved));
    expect(latest.showStrip).toBe(true);
    act(() => latest.closeStrip());
    expect(latest.showStrip).toBe(false);
  });

  describe('PDK-179: a hold in the strip and Fix it', () => {
    const element = box('a', 0);
    const copy = { blob: new Blob(['x']), name: 'out.pdf' };
    const held = withSave({ at: 'held', copy, action: 'download' });
    const checking = withSave({ at: 'checking', copy });
    const saved = withSave({ at: 'saved', copy, anyway: null });

    function holdInStrip() {
      const show = mount(stateWith([element]));
      act(() => latest.handleToolbarDownload());
      show(stateWith([element], held));
      expect(latest.showStrip).toBe(true);
      expect(latest.downloadConfirmed).toBe(false);
      return show;
    }

    it('the strip follows Fix it and comes back with the fixed copy, confirming that save', () => {
      const show = holdInStrip();
      act(() => latest.followFix());
      show(stateWith([element], edited));
      show(stateWith([element], (state) => checking(edited(state))));
      expect(latest.showStrip).toBe(false);
      show(stateWith([element], (state) => saved(edited(state))));
      expect(latest.showStrip).toBe(true);
      expect(latest.downloadConfirmed).toBe(true);
    });

    it('the strip comes back with the hold when the fixed copy is held again', () => {
      const show = holdInStrip();
      act(() => latest.followFix());
      show(stateWith([element], edited));
      show(stateWith([element], (state) => held(edited(state))));
      expect(latest.showStrip).toBe(true);
    });

    it('an edit of the person\'s own still closes the strip for good', () => {
      const show = holdInStrip();
      show(stateWith([element], edited));
      show(stateWith([element], (state) => saved(edited(state))));
      expect(latest.showStrip).toBe(false);
    });
  });

  it('reads as ready while a copy is held over words alone, and as held when the copy came out wrong', () => {
    const state = stateWith([box('a', 0)], withSave({ at: 'held', copy: { blob: new Blob(['x']), name: 'out.pdf' }, action: 'download' }));
    const show = mount(state, undefined, { held: { wrong: false } as RedactDetails['held'] });
    expect(latest.finishFacts.phase).toBe('ready');
    show(state, { held: { wrong: true } as RedactDetails['held'] });
    expect(latest.finishFacts.phase).toBe('held');
  });

  it('says why a copy was not checked, and nothing otherwise', () => {
    const state = stateWith([box('a', 0)]);
    const show = mount(state);
    expect(latest.finishFacts.unchecked).toBeUndefined();
    for (const status of ['failed', 'updated'] as const) {
      show(state, { check: { status } });
      expect(latest.finishFacts.unchecked).toBe(status);
    }
    show(state, { check: { status: 'checking' } });
    expect(latest.finishFacts.unchecked).toBeUndefined();
  });

  it('says how the copy was taken: not yet, downloaded, shared', () => {
    mount(stateWith([box('a', 0)]));
    expect(latest.taken).toBeNull();
    act(() => recordAction('download'));
    expect(latest.taken).toBe('download');
    act(() => recordAction('share'));
    expect(latest.taken).toBe('share');
  });

  describe('Save to Drive', () => {
    let beacons: BeaconRecorder | undefined;
    beforeEach(() => {
      localStorage.setItem(DRIVE_TOKEN_KEY, JSON.stringify({ token: 'test-token' }));
    });
    afterEach(() => {
      beacons?.restore();
      setReportingEnabledForTests(false);
    });

    it('is offered once there is something to save and not while exporting', () => {
      mount(stateWith([]));
      expect(latest.drive.available).toBe(false);
      mount(stateWith([box('a', 0)]));
      expect(latest.drive.available).toBe(true);
      mount(stateWith([box('a', 0)], withSave({ at: 'making' })));
      expect(latest.drive.available).toBe(false);
    });

    it('reports its offer as Redact\'s', () => {
      beacons = installBeaconRecorder();
      setReportingEnabledForTests(true);
      resetUsageEventsForTests();
      vi.mocked(sendToSink).mockClear();
      mount(stateWith([box('a', 0)]));
      const events = vi.mocked(sendToSink).mock.calls.map(([event]) => event as unknown as { name: string; properties: { tool: string } });
      expect(events.filter((event) => event.name === 'tool_drive_shown').map((event) => event.properties.tool)).toEqual(['redact']);
    });

    it('builds the file it saves from the island export, and starts over when the document changes', async () => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the Drive tab opens in a new window, which jsdom cannot
      const opened = vi.spyOn(window, 'open').mockReturnValue({ closed: false } as Window);
      const show = mount(stateWith([box('a', 0)]));
      await act(async () => { latest.drive.save(); });
      expect(opened).toHaveBeenCalledTimes(1);
      expect(buildForDrive).toHaveBeenCalledTimes(1);
      expect(latest.drive.state).toBe('failed');

      show(stateWith([box('a', 0), box('b', 1)], (state) => ({ ...state, edits: { ...state.edits, documentRevision: state.edits.documentRevision + 1 } })));
      expect(latest.drive.state).toBe('idle');
    });
  });
});
