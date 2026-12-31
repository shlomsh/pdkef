// PDK-179: the saved copy is checked before it leaves the page. Download, Share and the hand-offs wait for the check;
// a finding holds the copy until the person picks Fix it or the way on, and a clean check goes ahead with no click.
import { render } from 'preact';
import { useReducer } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import useRedactExport from './useRedactExport.ts';
import { buildRedactedFile } from '../lib/buildRedactedFile.ts';
import { sendHandoff } from '#lib/handoff/sendHandoff.ts';
import { redactReducer, type RedactAction, type RedactState } from '../state/redactState.ts';
import { initialRedactStateFromPreferences } from '../lib/initialRedactState.ts';
import { finishPhaseOf } from '../state/redactState.ts';
import type { CheckVerdict } from '../lib/checkGate.ts';
import { unreadNote } from '../lib/check/checkCopy.ts';
import { marksKey } from '../lib/pictureStore.ts';
import { copyOf, isSaving } from '../lib/saveStep.ts';
import { makingShare } from '../lib/saveWork.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { englishRedactMessages } from '../messages.ts';
import { sendToSink } from '#lib/telemetry/analyticsSink.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { resetUsageEventsForTests } from '#lib/telemetry/productAnalytics.ts';
import { installBeaconRecorder } from '../../../test/support/beaconRecorder.ts';
import { drainPromises } from '../../../test/support/drainPromises.ts';

vi.mock('../lib/buildRedactedFile.ts', { spy: true });
vi.mock('#lib/handoff/sendHandoff.ts', { spy: true });
// Spy-through: the real events run; the sink shows what was handed to it.
vi.mock('#lib/telemetry/analyticsSink.ts', { spy: true });

const box = { id: 'b1', type: 'blackout' as const, pageIndex: 0, left: 10, top: 10, width: 20, height: 20 };
/** One buffer for the whole file, as the session keeps it. */
const sourceBytes = new ArrayBuffer(8);
const made = new Blob(['%PDF-made'], { type: 'application/pdf' });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

describe('useRedactExport waits for the saved-file check (PDK-179)', () => {
  let container = document.createElement('div');
  let api: ReturnType<typeof useRedactExport>;
  let state: RedactState;
  let dispatchAction: (action: RedactAction) => void = () => {};
  let clicks: string[];
  /** The presses and files the action log hears of (plainActions.ts). */
  let noted: string[] = [];
  let verdict: ReturnType<typeof deferred<CheckVerdict>>;
  let revisionAtOpen = 0;
  let pageLimit = 1024 ** 3;
  const onClick = (event: Event) => { const a = event.target as HTMLAnchorElement; if (a.download) clicks.push(a.download); };

  function Probe() {
    const [current, dispatch] = useReducer(redactReducer, undefined, initialRedactStateFromPreferences);
    dispatchAction = dispatch;
    state = current;
    const noting = (action: RedactAction) => { if (action.type === 'NOTED') noted.push(`${action.did.action} ${'to' in action.did ? action.did.to : ''}`); dispatch(action); };
    api = useRedactExport({ pageLimit, state: current, dispatch: noting, setAnnouncement: () => {}, setNeedsUnlock: () => {}, getFileBytes: () => sourceBytes });
    return null;
  }

  /** PDK-181: the check's result and the person's answer, as the analytics address got them. */
  const counted = () => vi.mocked(sendToSink).mock.calls.map(([event]) => event as { name: string; properties: Record<string, unknown> })
    .filter(({ name }) => name === 'tool_check_result' || name === 'tool_hold_answer')
    .map(({ name, properties: { build: _build, first: _first, source: _source, ms: _ms, ...rest } }) => [name, rest]);
  const result = (rest: object) => ['tool_check_result', { tool: 'redact', ...rest }];
  const answer = (value: string) => ['tool_hold_answer', { tool: 'redact', answer: value, why_word: true, why_box: true }];
  const heldResult = result({ result: 'held', why_word: true, why_box: true });
  const holdDownload = async () => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve({ found: ['word', 'box'] }); });
    await until(() => finishPhaseOf(state) === 'held');
  };

  function open(name = 'secret.pdf', type = 'application/pdf', elements = [box]) {
    act(() => dispatchAction({
      type: 'FILE_INITIALIZED',
      file: new File(['%PDF-source'], name, { type }),
      restored: false, elements, past: [], carried: undefined,
      brush: { mode: 'box', size: 12 }, activeColor: '#ffffff', activeBlurStrength: 0.3,
    }));
  }

  const until = (condition: () => unknown) => vi.waitFor(() => expect(condition()).toBeTruthy(), { timeout: 2000 });
  const checking = () => until(() => finishPhaseOf(state) === 'checking');
  const heldFor = () => (state.save.at === 'held' ? state.save.action : null);

  beforeEach(() => {
    document.body.click(); // a new test starts from a new tap (onePerTap.ts)
    vi.stubEnv('PUBLIC_ANALYTICS_HOST', 'https://e.example.test');
    vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
    resetUsageEventsForTests();
    vi.mocked(sendToSink).mockClear();
    clicks = [];
    noted = [];
    verdict = deferred<CheckVerdict>();
    document.body.appendChild(container);
    document.addEventListener('click', onClick, { capture: true });
    act(() => render(<Probe />, container));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the ordering is the subject; the real build is tested in buildRedactedFile.test.ts
    vi.mocked(buildRedactedFile).mockImplementation(async () => made);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real hand-off target in jsdom; sendHandoff has its own tests
    vi.mocked(sendHandoff).mockImplementation(async () => true);
    api.checkGate.check = async (_blob, onProgress) => { onProgress(0.5, { step: 'check', page: 2, pages: 4 }); return verdict.promise; };
    open();
    revisionAtOpen = state.edits.documentRevision;
  });
  afterEach(() => {
    document.removeEventListener('click', onClick, { capture: true });
    act(() => render(null, container));
    container.remove();
    container = document.createElement('div');
    vi.mocked(buildRedactedFile).mockReset();
    vi.mocked(sendHandoff).mockReset();
    vi.unstubAllEnvs();
  });

  it('nothing downloads while the check runs, and the bar goes on from where making the copy left it', async () => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    expect(clicks).toEqual([]);
    const share = makingShare({ elements: state.edits.elements, pages: state.document.numPages, pictures: false, picture: false });
    expect(api.progress.get().fraction).toBeCloseTo((1 + share) / 2);
    expect(api.progress.get().detail).toEqual({ step: 'check', page: 2, pages: 4 });
    expect(isSaving(state.save)).toBe(true);
  });

  describe('the pictures kept for the next save (PDK-301)', () => {
    const marks = marksKey([box]);
    /** The store the build was handed, with the page's picture in it as a real build leaves it. */
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: what the check does with the pictures is the subject; the real build is tested in redact.test.js
    const keepOne = () => vi.mocked(buildRedactedFile).mockImplementation(async ({ store, source }) => {
      store!.open(source, [0]);
      store!.keep(source, 0, marks, { jpeg: new Uint8Array(4), width: 1, height: 1 });
      return made;
    });
    const kept = () => vi.mocked(buildRedactedFile).mock.lastCall![0].store!.take(0, marks) !== undefined;
    const saveWith = async (answer: CheckVerdict) => {
      keepOne();
      await act(async () => { api.handleDownloadPdf(); });
      await checking();
      expect(kept()).toBe(true);
      await act(async () => { verdict.resolve(answer); await drainPromises(); });
    };

    it.each<[string, CheckVerdict]>([['a clean copy', 'clean'], ['a word left somewhere else', { found: ['word'] }], ['a part of the original nobody could read', { unread: { structure: false, unusedParts: true, coveredWords: [] } }]])('stay after %s', async (_, answer) => {
      await saveWith(answer);
      expect(kept()).toBe(true);
    });

    it.each<[string, CheckVerdict]>([
      ['a box that came out see-through', { found: ['box'] }], ['a page of the wrong shape', { found: ['word', 'structure'] }],
      ['words deleted and still there', { found: ['word'], undeleted: true }], ['a check that could not run', 'unchecked'], ['a check that says why it could not run', { unchecked: 'failed' }],
    ])('go after %s, so trying again draws it again', async (_, answer) => {
      await saveWith(answer);
      expect(kept()).toBe(false);
    });

    it('stay while the copy is made again without its file details', async () => {
      await saveWith({ found: ['word'], clean: [] });
      const [first, again] = vi.mocked(buildRedactedFile).mock.calls.slice(-2).map(([opts]) => opts);
      expect(again.store).toBe(first.store);
      expect(first.store!.take(0, marks)).toBeDefined();
    });

    it('are of the very bytes every save of the file is made from', async () => {
      await saveWith('clean');
      const { source, store } = vi.mocked(buildRedactedFile).mock.lastCall![0];
      expect(source).toBe(sourceBytes);
      expect(store!.missing(sourceBytes, [box])).toEqual([]);
    });

    it('go when the device turns out to have less room', async () => {
      await saveWith('clean');
      const { store } = vi.mocked(buildRedactedFile).mock.lastCall![0];
      pageLimit /= 2;
      act(() => dispatchAction({ type: 'ANNOUNCED', message: 'again' }));
      expect(store!.take(0, marks)).toBeUndefined();
    });

    it('go when the build fails, which also gives the memory back', async () => {
      keepOne();
      await act(async () => { api.handleDownloadPdf(); });
      await act(async () => { verdict.resolve('clean'); await drainPromises(); });
      const { store } = vi.mocked(buildRedactedFile).mock.lastCall![0];
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a build that throws; the real build is tested in buildRedactedFile.test.ts
      vi.mocked(buildRedactedFile).mockImplementation(async () => { throw new Error('no'); });
      act(() => dispatchAction({ type: 'EXPORT_OUTDATED', announcement: '' }));
      await act(async () => { await api.handleSavePdf('share'); });
      expect(store!.take(0, marks)).toBeUndefined();
    });

    it('go with their file', async () => {
      await saveWith('clean');
      const { store } = vi.mocked(buildRedactedFile).mock.lastCall![0];
      open('another.pdf');
      expect(store!.take(0, marks)).toBeUndefined();
    });
  });

  it.each(['share', 'drive'] as const)('a clean check lets the copy go by %s, counted as clean', async (way) => {
    await act(async () => { if (way === 'share') void api.handleSavePdf('share'); else void api.buildForDrive(); });
    await checking();
    await act(async () => { verdict.resolve('clean'); });
    await until(() => finishPhaseOf(state) === 'saved');
    expect(counted()).toEqual([result({ result: 'clean' })]);
    expect(noted[0]).toBe(`press_download ${way}`);
  });

  it('a clean check downloads with no extra click', async () => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve('clean'); });
    await until(() => clicks.length === 1);
    expect(clicks).toEqual(['redacted_secret.pdf']);
    expect(finishPhaseOf(state)).toBe('saved');
  });

  it('the check\'s own time goes with its result, and the wait on a hold is not in the download\'s (PDK-226)', async () => {
    const beacons = installBeaconRecorder();
    onTestFinished(() => { vi.useRealTimers(); setReportingEnabledForTests(false); beacons.restore(); });
    setReportingEnabledForTests(true);
    vi.useFakeTimers({ toFake: ['performance'] });
    const bands = () => vi.mocked(sendToSink).mock.calls.map(([event]) => event as { name: string; properties: Record<string, unknown> })
      .filter(({ name }) => name === 'tool_check_result' || name === 'tool_result_ready').map(({ name, properties }) => [name, properties.ms]);
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    vi.advanceTimersByTime(2000);
    await act(async () => { verdict.resolve({ found: ['word', 'box'] }); });
    await until(() => finishPhaseOf(state) === 'held');
    vi.advanceTimersByTime(60_000);
    await act(async () => { api.answerHold({ kind: 'anyway' }); });
    await until(() => clicks.length === 1);
    expect(bands()).toEqual([['tool_check_result', 'le2.5s'], ['tool_result_ready', 'le2.5s']]);
  });

  it('a check that could not run never blocks the download', async () => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve('unchecked'); });
    await until(() => clicks.length === 1);
  });

  it('a finding holds the copy and gives the editor back; nothing downloads until "Download anyway"', async () => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve({ found: ['word', 'box'] }); });
    await until(() => finishPhaseOf(state) === 'held');
    expect(heldFor()).toBe('download');
    expect(isSaving(state.save)).toBe(false);
    await act(async () => { await drainPromises(); });
    expect(clicks).toEqual([]);
    await act(async () => { api.answerHold({ kind: 'anyway' }); });
    await until(() => clicks.length === 1);
    expect(finishPhaseOf(state)).toBe('saved');
  });

  it.each(['download', 'share'] as const)('words left somewhere never hold a %s: the copy goes, and says it has them', async (way) => {
    const beacons = installBeaconRecorder();
    onTestFinished(() => { setReportingEnabledForTests(false); beacons.restore(); });
    setReportingEnabledForTests(true);
    await act(async () => { void api.handleSavePdf(way); });
    await checking();
    await act(async () => { verdict.resolve({ found: ['word'] }); });
    // jsdom cannot share files, so a share is downloaded too.
    await until(() => clicks.length === 1);
    expect(state.save).toMatchObject({ at: 'saved', anyway: way });
    expect(state.view.announcement).toContain(englishRedactMessages.savedStarted);
    expect(counted()).toEqual([result({ result: 'held', why_word: true })]);
  });

  it('a copy that went out with words left in it goes nowhere else as it is: a hand-off checks its own, and asks', async () => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve({ found: ['word'] }); });
    await until(() => clicks.length === 1);
    verdict = deferred<CheckVerdict>();
    const handoff = api.requestHandoff('compress');
    await checking();
    await act(async () => { verdict.resolve({ found: ['word'] }); });
    await until(() => heldFor() === 'handoff');
    expect(sendHandoff).not.toHaveBeenCalled();
    await act(async () => { api.answerHold({ kind: 'anyway' }); });
    await handoff;
    expect(sendHandoff).toHaveBeenCalledTimes(1);
  });

  it('a hold answered as stale, the note closed, is released with nothing downloaded and no error', async () => {
    await holdDownload();
    await act(async () => { api.answerHold({ kind: 'stale' }); });
    await act(async () => { await drainPromises(); });
    expect(heldFor()).toBeNull();
    expect(clicks).toEqual([]);
    expect(state.save).toEqual({ at: 'idle' });
  });

  it.each([
    { over: 'words a Delete left behind', found: ['word'] as const, undeleted: true as const, line: formatMessage(englishRedactMessages.finish.held, { name: 'redacted_secret.pdf' }) },
    { over: 'a box not solid', found: ['word', 'box'] as const, line: formatMessage(englishRedactMessages.finish.held, { name: 'redacted_secret.pdf' }) },
  ])('announces the held line over a copy that came out wrong: $over', async ({ found, line, undeleted }) => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve({ found, undeleted }); });
    await until(() => finishPhaseOf(state) === 'held');
    expect(state.view.announcement).toBe(line);
  });

  it('Fix it downloads the fixed copy, not the held one', async () => {
    const createUrl = vi.spyOn(URL, 'createObjectURL');
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve({ found: ['word', 'box'] }); });
    await until(() => finishPhaseOf(state) === 'held');
    const fixed = { blob: new Blob(['%PDF-fixed'], { type: 'application/pdf' }), name: 'redacted_secret.pdf' };
    await act(async () => { api.answerHold({ kind: 'fix', result: Promise.resolve(fixed) }); });
    await until(() => clicks.length === 1);
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(createUrl.mock.calls[0]![0]).toBe(fixed.blob);
    expect(noted).toEqual(['press_download download', 'get_file download']);
    createUrl.mockRestore();
  });

  it('each copy is counted once with what it hides, a picture too, and one the document moved on from never', async () => {
    const beacons = installBeaconRecorder();
    onTestFinished(() => { setReportingEnabledForTests(false); beacons.restore(); });
    setReportingEnabledForTests(true);
    const saves = () => vi.mocked(sendToSink).mock.calls.map(([event]) => event).filter(({ name }) => name === 'tool_save')
      .map(({ properties }) => [properties.marked_pages, properties.elements]);
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    open('photo.png', 'image/png', [box, { ...box, id: 'b2' }]);
    await act(async () => { verdict.resolve('clean'); await drainPromises(); });
    expect(saves()).toEqual([]);
    await act(async () => { api.handleDownloadPdf(); });
    await until(() => clicks.length === 1);
    expect(saves()).toEqual([['1', '2_10']]);
  });

  it('a Fix it that made nothing downloads nothing', async () => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve({ found: ['word', 'box'] }); });
    await until(() => finishPhaseOf(state) === 'held');
    await act(async () => { api.answerHold({ kind: 'fix', result: Promise.resolve(null) }); });
    await act(async () => { await drainPromises(); });
    expect(clicks).toEqual([]);
  });

  it('a new file while held lets the held copy go without a download', async () => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve({ found: ['word', 'box'] }); });
    await until(() => finishPhaseOf(state) === 'held');
    open('other.pdf');
    await until(() => heldFor() === null);
    await act(async () => { await drainPromises(); });
    expect(clicks).toEqual([]);
  });

  it('a hand-off waits for the check too', async () => {
    let handed = false;
    const handoff = api.requestHandoff('compress').then(() => { handed = true; });
    await checking();
    expect(sendHandoff).not.toHaveBeenCalled();
    await act(async () => { verdict.resolve('clean'); });
    await handoff;
    expect(handed).toBe(true);
    expect(sendHandoff).toHaveBeenCalledTimes(1);
  });

  it('a held hand-off neither hands on nor says it failed; "Use it anyway" carries on', async () => {
    const handoff = api.requestHandoff('compress');
    await checking();
    await act(async () => { verdict.resolve({ found: ['word', 'box'] }); });
    await until(() => heldFor() === 'handoff');
    expect(sendHandoff).not.toHaveBeenCalled();
    expect(state.handoffFailed).toBe(false);
    await act(async () => { api.answerHold({ kind: 'anyway' }); });
    await handoff;
    expect(sendHandoff).toHaveBeenCalledTimes(1);
  });

  it('a held copy is never handed on or sent to Drive as it is', async () => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve({ found: ['word', 'box'] }); });
    await until(() => finishPhaseOf(state) === 'held');
    // A second press makes and checks the copy again rather than passing the held one along.
    verdict = deferred<CheckVerdict>();
    const drive = api.buildForDrive();
    await checking();
    expect(buildRedactedFile).toHaveBeenCalledTimes(2);
    await act(async () => { verdict.resolve('clean'); });
    expect(await drive).toMatchObject({ blob: made });
  });

  it('a copy let through with "Download anyway" goes nowhere else as it is: a hand-off checks its own (review)', async () => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve({ found: ['word', 'box'] }); });
    await until(() => finishPhaseOf(state) === 'held');
    await act(async () => { api.answerHold({ kind: 'anyway' }); });
    await until(() => clicks.length === 1);
    verdict = deferred<CheckVerdict>();
    const handoff = api.requestHandoff('compress');
    await checking();
    expect(buildRedactedFile).toHaveBeenCalledTimes(2);
    expect(sendHandoff).not.toHaveBeenCalled();
    await act(async () => { verdict.resolve({ found: ['word', 'box'] }); });
    await until(() => heldFor() === 'handoff');
    await act(async () => { api.answerHold({ kind: 'anyway' }); });
    await handoff;
    expect(sendHandoff).toHaveBeenCalledTimes(1);
  });

  it('a copy still being checked is never handed on or sent to Drive (review)', async () => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    const drive = api.buildForDrive();
    await act(async () => { await drainPromises(); });
    expect(buildRedactedFile).toHaveBeenCalledTimes(2);
    await act(async () => { verdict.resolve('clean'); });
    expect(await drive).toMatchObject({ blob: made });
  });

  it('a chip held over a word carries on with "Use it anyway" (PDK-204)', async () => {
    const handoff = api.requestHandoff('compress');
    await checking();
    await act(async () => { verdict.resolve({ found: ['word'] }); });
    await until(() => heldFor() === 'handoff');
    expect(sendHandoff).not.toHaveBeenCalled();
    await act(async () => { api.answerHold({ kind: 'anyway' }); });
    await handoff;
    expect(sendHandoff).toHaveBeenCalledTimes(1);
  });

  it('pressing Download while a chip is held drops the chip quietly, with no hand-off error (PDK-204)', async () => {
    const handoff = api.requestHandoff('compress');
    await checking();
    await act(async () => { verdict.resolve({ found: ['word'] }); });
    await until(() => heldFor() === 'handoff');
    verdict = deferred<CheckVerdict>();
    await act(async () => { api.handleDownloadPdf(); });
    await act(async () => { await handoff; });
    await checking();
    await act(async () => { verdict.resolve('clean'); });
    await until(() => clicks.length === 1);
    expect(state.handoffFailed).toBe(false);
    expect(sendHandoff).not.toHaveBeenCalled();
  });

  it('a chip on a copy already saved goes on at once (PDK-204)', async () => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve('clean'); });
    await until(() => clicks.length === 1);
    await act(async () => { await api.requestHandoff('compress'); });
    expect(buildRedactedFile).toHaveBeenCalledTimes(1);
    expect(sendHandoff).toHaveBeenCalledTimes(1);
  });

  it('pressing Download again on a held copy keeps the same hold: nothing is made or checked again (PDK-204)', async () => {
    await holdDownload();
    await act(async () => { api.handleDownloadPdf(); });
    await act(async () => { await drainPromises(); });
    expect(buildRedactedFile).toHaveBeenCalledTimes(1);
    expect(finishPhaseOf(state)).toBe('held');
    expect(counted()).toEqual([heldResult]);
    await act(async () => { api.answerHold({ kind: 'anyway' }); });
    await until(() => clicks.length === 1);
  });

  it('preparing Share again on a copy held for Share keeps the hold too (PDK-204)', async () => {
    await act(async () => { void api.handleSavePdf('share'); });
    await checking();
    await act(async () => { verdict.resolve({ found: ['word', 'box'] }); });
    await until(() => heldFor() === 'share');
    await act(async () => { void api.handleSavePdf('share'); });
    await act(async () => { await drainPromises(); });
    expect(buildRedactedFile).toHaveBeenCalledTimes(1);
    expect(heldFor()).toBe('share');
  });

  it('after "Download anyway", Download gives the same copy again and asks nothing (PDK-204)', async () => {
    const createUrl = vi.spyOn(URL, 'createObjectURL');
    await holdDownload();
    await act(async () => { api.answerHold({ kind: 'anyway' }); });
    await until(() => clicks.length === 1);
    document.body.click(); // the next tap
    await act(async () => { api.handleDownloadPdf(); });
    await until(() => clicks.length === 2);
    expect(buildRedactedFile).toHaveBeenCalledTimes(1);
    expect(createUrl.mock.calls.map(([blob]) => blob)).toEqual([made, made]);
    expect(noted).toEqual(['press_download download', 'get_file download', 'press_download download', 'get_file download']);
    expect(finishPhaseOf(state)).toBe('saved');
    createUrl.mockRestore();
  });

  it('after "Download anyway", a changed document is made and checked again (PDK-204)', async () => {
    await holdDownload();
    await act(async () => { api.answerHold({ kind: 'anyway' }); });
    await until(() => clicks.length === 1);
    open('secret.pdf');
    await until(() => copyOf(state.save) === null);
    verdict = deferred<CheckVerdict>();
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    expect(buildRedactedFile).toHaveBeenCalledTimes(2);
    expect(clicks).toHaveLength(1);
  });

  it('Share waits too, and "Share anyway" lets the copy go', async () => {
    await act(async () => { void api.handleSavePdf('share'); });
    await checking();
    await act(async () => { verdict.resolve({ found: ['word', 'box'] }); });
    await until(() => heldFor() === 'share');
    expect(api.shareReady).toBe(false);
    expect(clicks).toEqual([]);
    await act(async () => { api.answerHold({ kind: 'anyway' }); });
    // jsdom cannot share files, so the copy goes the way a browser without sharing sends it: downloaded.
    await until(() => clicks.length === 1);
  });

  it.each(['clean', 'unchecked'] as const)('counts a check that came back %s, once, before the copy goes (PDK-181)', async (value) => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    expect(counted()).toEqual([]);
    await act(async () => { verdict.resolve(value); });
    await until(() => clicks.length === 1);
    expect(counted()).toEqual([result({ result: value })]);
  });

  it('a copy with an unread part goes, says so aloud, and is counted as partial (PDK-251)', async () => {
    const unread = { structure: true, unusedParts: false, coveredWords: [] };
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve({ unread }); });
    await until(() => clicks.length === 1);
    expect(counted()).toEqual([result({ result: 'partial' })]);
    expect(state.view.announcement).toBe(`${englishRedactMessages.savedStarted} ${unreadNote(unread)}`);
  });

  it('a hand-off with an unread part waits for the person to read it, and the same press again goes on', async () => {
    const unread = { structure: true, unusedParts: false, coveredWords: [] };
    await act(async () => { void api.requestHandoff('compress'); });
    await checking();
    await act(async () => { verdict.resolve({ unread }); });
    await until(() => !api.handoffBusy);
    expect(sendHandoff).not.toHaveBeenCalled();
    expect(state.save).toMatchObject({ at: 'saved', waitsFor: 'compress' });
    expect(state.view.announcement).toBe(`Your file is ready. Press “Compress it” again to go on. ${unreadNote(unread)}`);
    await act(async () => { await api.requestHandoff('compress'); });
    expect(sendHandoff).toHaveBeenCalledTimes(1);
    expect(buildRedactedFile).toHaveBeenCalledTimes(1);
  });

  it.each(['failed', 'updated'] as const)('a hand-off whose check could not run (%s) waits the same way, and the same press again goes on', async (unchecked) => {
    await act(async () => { void api.requestHandoff('sign'); });
    await checking();
    await act(async () => { verdict.resolve({ unchecked }); });
    await until(() => !api.handoffBusy);
    expect(sendHandoff).not.toHaveBeenCalled();
    expect(state.save).toMatchObject({ at: 'saved', waitsFor: 'sign' });
    expect(state.view.announcement).toBe(`Your file is ready. Press “Sign it” again to go on. ${englishRedactMessages.check[unchecked]}`);
    expect(counted()).toEqual([result({ result: 'unchecked' })]);
    await act(async () => { await api.requestHandoff('sign'); });
    expect(sendHandoff).toHaveBeenCalledTimes(1);
    expect(buildRedactedFile).toHaveBeenCalledTimes(1);
  });

  it('a download whose check could not run goes, and says so aloud', async () => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve({ unchecked: 'failed' }); });
    await until(() => clicks.length === 1);
    expect(state.view.announcement).toBe(`${englishRedactMessages.savedStarted} ${englishRedactMessages.check.failed}`);
  });

  it('counts a hold with its reasons, and "Download anyway" as the answer (PDK-181)', async () => {
    await holdDownload();
    expect(counted()).toEqual([heldResult]);
    await act(async () => { api.answerHold({ kind: 'anyway' }); });
    await until(() => clicks.length === 1);
    expect(counted()).toEqual([heldResult, answer('anyway')]);
  });

  it('counts Fix it once, though its edit moves the document on right after (PDK-181)', async () => {
    await holdDownload();
    await act(async () => {
      api.answerHold({ kind: 'fix', result: Promise.resolve(null) });
      dispatchAction({ type: 'EXPORT_OUTDATED', announcement: '' });
      open('secret.pdf');
    });
    await act(async () => { await drainPromises(); });
    expect(counted()).toEqual([heldResult, answer('fix')]);
  });

  it.each([
    ['closed the question', { kind: 'stale' }, 'stopped'],
    ['asked for a fix that then failed', { kind: 'fix', result: Promise.resolve(null) }, null],
  ] as const)('a save to Drive is stopped only when the person %s', async (_what, decision, ends) => {
    let ended: unknown = 'still going';
    void api.buildForDrive().then((made) => { ended = made; });
    await checking();
    await act(async () => { verdict.resolve({ found: ['word'] }); });
    await until(() => finishPhaseOf(state) === 'held');
    await act(async () => { api.answerHold(decision); await drainPromises(); });
    expect(ended).toBe(ends);
  });

  it('counts a hold the person moved on from as neither (PDK-181)', async () => {
    await holdDownload();
    open('other.pdf');
    await until(() => heldFor() === null);
    await act(async () => { await drainPromises(); });
    expect(counted()).toEqual([heldResult, answer('neither')]);
  });

  it('does not count a check whose document changed while it ran (PDK-181)', async () => {
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    open('other.pdf');
    await act(async () => { verdict.resolve('unchecked'); await drainPromises(); });
    expect(counted()).toEqual([]);
    expect(clicks).toEqual([]);
  });

  it('does not count a picture, which has no check to run (PDK-181)', async () => {
    open('photo.png', 'image/png');
    await act(async () => { api.handleDownloadPdf(); });
    await checking();
    await act(async () => { verdict.resolve('unchecked'); });
    await until(() => clicks.length === 1);
    expect(counted()).toEqual([]);
  });

  describe('file details that are the only reason to hold are taken out by themselves', () => {
    const title = { kind: 'title' as const, text: 'Secret' };
    const dirty: CheckVerdict = { found: ['word'], clean: [title] };
    const cleanedBlob = new Blob(['%PDF-cleaned'], { type: 'application/pdf' });
    let verdicts: CheckVerdict[];

    beforeEach(() => {
      verdicts = [dirty, 'clean'];
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the ordering is the subject; the real build is tested in buildRedactedFile.test.ts
      vi.mocked(buildRedactedFile).mockImplementationOnce(async () => made).mockImplementationOnce(async () => cleanedBlob);
      api.checkGate.check = async () => verdicts.shift()!;
    });

    it('makes the copy again without them, checks it and lets it go, with no hold and no undo step', async () => {
      const createUrl = vi.spyOn(URL, 'createObjectURL');
      await act(async () => { api.handleDownloadPdf(); });
      await until(() => clicks.length === 1);
      expect(buildRedactedFile).toHaveBeenCalledTimes(2);
      expect(vi.mocked(buildRedactedFile).mock.calls[1]![0].removedPlaces).toEqual([title]);
      expect(createUrl.mock.calls.map(([blob]) => blob)).toEqual([cleanedBlob]);
      expect(finishPhaseOf(state)).toBe('saved');
      expect(copyOf(state.save)).toMatchObject({ blob: cleanedBlob, cleaned: 'title' });
      expect(state.edits.history.past).toEqual([]);
      expect(state.edits.documentRevision).toBe(revisionAtOpen);
      expect(counted()).toEqual([result({ result: 'clean' })]);
      createUrl.mockRestore();
    });

    it('counts one press once', async () => {
      const beacons = installBeaconRecorder();
      onTestFinished(() => { setReportingEnabledForTests(false); beacons.restore(); });
      setReportingEnabledForTests(true);
      await act(async () => { api.handleDownloadPdf(); });
      await until(() => clicks.length === 1);
      const names = vi.mocked(sendToSink).mock.calls.map(([event]) => (event as { name: string }).name);
      expect(names.filter((name) => name === 'tool_operation_started')).toHaveLength(1);
      expect(names.filter((name) => name === 'tool_result_ready')).toHaveLength(1);
      // The copy made first and thrown away is no press and no file.
      expect(noted).toEqual(['press_download download', 'get_file download']);
    });

    it('does not do it twice: a second copy that still has the word there goes with it left, and claims no removal', async () => {
      verdicts = [dirty, dirty];
      await act(async () => { api.handleDownloadPdf(); });
      await until(() => clicks.length === 1);
      expect(heldFor()).toBeNull();
      expect(buildRedactedFile).toHaveBeenCalledTimes(2);
      expect(copyOf(state.save)?.cleaned).toBeUndefined();
      expect(state.view.announcement).toBe(englishRedactMessages.savedStarted);
    });

    it('delivers nothing when the document changed while the second copy was made', async () => {
      const second = deferred<Blob>();
      vi.mocked(buildRedactedFile).mockReset();
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the edit has to land while the second build runs
      vi.mocked(buildRedactedFile).mockImplementationOnce(async () => made).mockImplementationOnce(() => second.promise);
      await act(async () => { api.handleDownloadPdf(); });
      await until(() => vi.mocked(buildRedactedFile).mock.calls.length === 2);
      open('other.pdf');
      await act(async () => { second.resolve(cleanedBlob); await drainPromises(); });
      expect(clicks).toEqual([]);
      expect(copyOf(state.save)).toBeNull();
    });

    it('never passes the copy with the details in it to a hand-off while the second one is made', async () => {
      const second = deferred<Blob>();
      vi.mocked(buildRedactedFile).mockReset();
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the hand-off has to be asked while the second build runs
      vi.mocked(buildRedactedFile).mockImplementationOnce(async () => made).mockImplementationOnce(() => second.promise).mockImplementation(async () => cleanedBlob);
      verdicts = [dirty, 'clean'];
      await act(async () => { api.handleDownloadPdf(); });
      await until(() => vi.mocked(buildRedactedFile).mock.calls.length === 2);
      const drive = api.buildForDrive();
      await act(async () => { await drainPromises(); });
      expect(buildRedactedFile).toHaveBeenCalledTimes(3);
      await act(async () => { second.resolve(cleanedBlob); });
      await act(async () => { await drive; });
    });

    it('a hand-off is cleaned the same way and goes on', async () => {
      await act(async () => { await api.requestHandoff('compress'); });
      expect(sendHandoff).toHaveBeenCalledTimes(1);
      expect(buildRedactedFile).toHaveBeenCalledTimes(2);
      expect(state.handoffFailed).toBe(false);
    });
  });
});

