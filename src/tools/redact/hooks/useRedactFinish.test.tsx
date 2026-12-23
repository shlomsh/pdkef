import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useRedactFinish, { type RedactFinishState } from './useRedactFinish.ts';
import { initialRedactStateFromPreferences } from '../lib/initialRedactState.ts';
import { redactReducer, type RedactAction, type RedactState } from '../state/redactState.ts';
import type { RedactElement } from '../lib/redactElements.ts';
import { DRIVE_TOKEN_KEY } from '#lib/handoff/driveSaveLink.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { sendToSink } from '#lib/telemetry/analyticsSink.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../../../test/support/beaconRecorder.ts';
import { resetUsageEventsForTests } from '#lib/telemetry/productAnalytics.ts';
import type { RedactDetails } from './useRedactDetails.ts';
import type { SavedFileCheckState } from './useSavedFileCheck.ts';
import type { Finding } from '../lib/check/types.ts';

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

  /** What was announced, in order. */
  const said: string[] = [];
  beforeEach(() => { said.length = 0; });

  type Found = { check?: SavedFileCheckState; repeats?: RedactDetails['repeats'] };
  function mount(state: RedactState, outputFileName = 'redacted_doc.pdf', first: Found = {}) {
    function Probe({ current, found: { check = { status: 'idle' }, repeats = null } }: { current: RedactState; found: Found }) {
      latest = useRedactFinish({
        state: current, handleDownloadPdf, buildForDrive, outputFileName, repeats,
        savedCheck: { state: check, detailsSurvived: [] }, seen: [], setAnnouncement: (message) => { said.push(message); },
      });
      return null;
    }
    const show = (current: RedactState, found: Found = {}) => act(() => render(<Probe current={current} found={found} />, root));
    show(state, first);
    return show;
  }

  it('counts boxes apart from deletions, and the pages that become pictures', () => {
    mount(stateWith([box('a', 0), box('b', 0), box('c', 2), deletion('d', 1), deletion('e', 1)]));
    expect(latest.finishFacts).toMatchObject({ boxCount: 3, deletionCount: 2, picturePages: 2, pageCount: 3 });
  });

  it('names the output file while a file is open, and nothing before one', () => {
    mount(stateWith([]));
    expect(latest.finishFacts.fileName).toBe('redacted_doc.pdf');
    mount(initialRedactStateFromPreferences());
    expect(latest.finishFacts.fileName).toBe('');
  });

  it('reads the phase, saved name and size from state', () => {
    const blob = new Blob([new Uint8Array(1234)]);
    mount(stateWith([box('a', 0)], (state) => ({
      ...state,
      finish: { ...state.finish, exportedForHandoff: { blob, name: 'saved_as.pdf' } },
    })));
    expect(latest.finishFacts).toMatchObject({ phase: 'saved', fileName: 'saved_as.pdf', fileSize: 1234 });
  });

  it('has no file size before a save, and is ready with a box and empty without one', () => {
    mount(stateWith([box('a', 0)]));
    expect(latest.finishFacts).toMatchObject({ phase: 'ready', fileSize: null });
    mount(stateWith([]));
    expect(latest.finishFacts.phase).toBe('empty');
  });

  it('shows no strip until the toolbar Download, then confirms it once the save lands, and closes on request', () => {
    const element = box('a', 0);
    const saved = (state: RedactState): RedactState => ({ ...state, finish: { ...state.finish, exportedForHandoff: { blob: new Blob(['x']), name: 'out.pdf' } } });
    const show = mount(stateWith([element]));
    expect(latest.showStrip).toBe(false);
    expect(latest.downloadConfirmed).toBe(false);

    act(() => latest.handleToolbarDownload());
    expect(handleDownloadPdf).toHaveBeenCalledTimes(1);
    expect(latest.showStrip).toBe(false);

    show(stateWith([element], saved));
    expect(latest.showStrip).toBe(true);
    expect(latest.downloadConfirmed).toBe(true);

    show(stateWith([element], (state) => ({ ...saved(state), document: { ...state.document, status: 'redacting' } })));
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
    const held = (state: RedactState): RedactState => ({ ...state, finish: { ...state.finish, exportedForHandoff: copy, held: 'download' } });
    const making = (state: RedactState): RedactState => ({ ...state, document: { ...state.document, status: 'redacting' }, finish: { ...state.finish, checking: true } });
    const saved = (state: RedactState): RedactState => ({ ...state, finish: { ...state.finish, exportedForHandoff: copy } });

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
      show(stateWith([element]));
      show(stateWith([element], making));
      expect(latest.showStrip).toBe(false);
      show(stateWith([element], saved));
      expect(latest.showStrip).toBe(true);
      expect(latest.downloadConfirmed).toBe(true);
    });

    it('the strip comes back with the hold when the fixed copy is held again', () => {
      const show = holdInStrip();
      act(() => latest.followFix());
      show(stateWith([element]));
      show(stateWith([element], held));
      expect(latest.showStrip).toBe(true);
    });

    it('an edit of the person\'s own still closes the strip for good', () => {
      const show = holdInStrip();
      show(stateWith([element]));
      show(stateWith([element], saved));
      expect(latest.showStrip).toBe(false);
    });
  });

  describe('PDK-185: what the check found, for the Saved message and out loud', () => {
    const element = box('a', 0);
    const saved = (state: RedactState): RedactState => ({ ...state, finish: { ...state.finish, exportedForHandoff: { blob: new Blob(['x']), name: 'out.pdf' } } });
    const delivered = (state: RedactState): RedactState => ({ ...saved(state), view: { ...state.view, announcement: 'Saved.' } });
    const exporting = (state: RedactState): RedactState => ({ ...saved(state), document: { ...state.document, status: 'redacting' } });
    const inTitle: Finding = { kind: 'in-place', place: 'title', text: 'Dana', placeIndex: 0 };
    const checked = (findings: Finding[], typed: Finding[] = []): SavedFileCheckState => ({
      status: 'done',
      typed: typed.map((finding) => ({ term: { label: 'Levi', source: 'typed', finder: () => [] }, findings: [finding] })),
      outcome: {
        results: [{ term: { label: 'Dana', source: 'covered', finder: () => [] }, findings }],
        unsolidPages: [], structure: { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] },
        context: { original: [], boxes: [], saved: { pages: [{}, {}], places: [], picturePages: [0] } },
      },
    } as unknown as SavedFileCheckState);
    const repeats = { found: [{ label: 'Bakery', pages: [1] }], hide: 'cover' as const };

    it('has a result only once the copy is saved', () => {
      const show = mount(stateWith([element], exporting), undefined, { check: checked([inTitle]) });
      expect(latest.result).toBeNull();
      show(stateWith([element], saved), { check: checked([inTitle]) });
      expect(latest.result).toEqual({ kind: 'look', text: '1 thing to look at' });
    });

    it('lets the rating question wait through what the person does about it, until a copy has nothing to say or the message is closed (PDK-186)', () => {
      const inSight: Finding = { kind: 'in-text', pageIndex: 1 };
      const other = [element, box('b', 1)];
      const afterMessage = () => {
        const show = mount(stateWith([element], exporting));
        act(() => { latest.handleToolbarDownload(); recordAction('download'); });
        show(stateWith([element], delivered), { check: checked([inSight]), repeats });
        expect(latest.showStrip).toBe(true);
        expect(latest.askRating).toBe(false);
        return show;
      };
      const show = afterMessage();
      // A second box, the copy with it being made, and that copy held: the message is gone, what it said is not done with.
      for (const doing of [(state: RedactState) => state, exporting, (state: RedactState): RedactState => ({ ...saved(state), finish: { ...saved(state).finish, held: 'download' } })]) {
        show(stateWith(other, doing));
        expect(latest.askRating).toBe(false);
      }
      show(stateWith(other, delivered), { check: checked([]) });
      expect(latest.askRating).toBe(true);

      afterMessage();
      act(() => latest.closeStrip());
      expect(latest.askRating).toBe(true);
    });

    it('says it once for each saved copy, after what the save said', () => {
      const show = mount(stateWith([element], exporting));
      expect(said).toEqual([]);
      show(stateWith([element], delivered), { check: checked([inTitle]) });
      expect(said).toEqual(['Saved. 1 thing to look at']);
      // Their own search in the check, and closing the message, are not a new copy.
      show(stateWith([element], delivered), { check: checked([inTitle], [inTitle]) });
      act(() => latest.closeStrip());
      expect(said).toHaveLength(1);
      show(stateWith([element], exporting));
      show(stateWith([element], delivered), { check: checked([inTitle]) });
      expect(said).toHaveLength(2);
    });

    it('is quiet when the check found nothing or did not run: the message and the check say that', () => {
      const show = mount(stateWith([element], exporting));
      show(stateWith([element], saved), { check: checked([]) });
      expect(latest.result?.kind).toBe('clear');
      show(stateWith([element], exporting));
      show(stateWith([element], saved), { check: { status: 'failed' } });
      expect(latest.result?.kind).toBe('unchecked');
      expect(said).toEqual([]);
    });

    it('says the repeats and the rest in one go, and only the repeats open the message by themselves', () => {
      const show = mount(stateWith([element], exporting));
      show(stateWith([element], saved), { check: checked([inTitle]) });
      expect(latest.showStrip).toBe(false);
      show(stateWith([element], exporting));
      said.length = 0;
      show(stateWith([element], delivered), { check: checked([inTitle]), repeats });
      expect(said).toEqual(['Saved. “Bakery” is also on page 2. 1 thing to look at']);
      expect(latest.showStrip).toBe(true);
    });
  });

  it('learns of a download or a share, for the rating ask', () => {
    mount(stateWith([box('a', 0)]));
    expect(latest.askRating).toBe(false);
    act(() => recordAction('download'));
    expect(latest.askRating).toBe(true);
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
      mount(stateWith([box('a', 0)], (state) => ({ ...state, document: { ...state.document, status: 'redacting' } })));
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
