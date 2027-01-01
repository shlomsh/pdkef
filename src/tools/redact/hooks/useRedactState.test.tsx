// @vitest-environment jsdom
// lib/actionLog.ts through the hook that feeds it: Redact says each thing a person does as one plain fact, in order, with the marks then on the file.
import { act } from 'preact/test-utils';
import { render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSinkForTests, sendTogether } from '#lib/telemetry/analyticsSink.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { sinkCaptures } from '../../../test/support/sinkEvents.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../../../test/support/beaconRecorder.ts';
import { MAX_ACTIONS } from '../lib/actionLog.ts';
import type { RedactElement } from '../lib/redactElements.ts';
import type { RedactAction, RedactState } from '../state/redactState.ts';
import useRedactState from './useRedactState.ts';
import useRedactCommands from './useRedactCommands.ts';

const FILE = new File(['x'], 'secret-name.pdf');
const IDS = { browser: 'b'.repeat(32), document: 'd'.repeat(32) };
const box = (id: string, more = {}) => ({ id, pageIndex: 0, type: 'blur', left: 1, top: 1, width: 5, height: 5, ...more }) as RedactElement;
const said = { announcement: '' };

let root: HTMLElement;
let recorder: BeaconRecorder;
let state: RedactState;
let heard: ReturnType<typeof useRedactState>;
let commands: ReturnType<typeof useRedactCommands<RedactElement>>;

const step = (...steps: RedactAction[]) => act(() => { for (const one of steps) heard.dispatch(one); });
const facts = async () => sinkCaptures(await recorder.bodies()).filter(({ event }) => event === 'tool_action');
/** What was done, without what every fact carries. */
const done = async () => (await facts()).map(({ properties }) => {
  const { tool: _t, document: _d, device: _v, os: _o, ios_version: _i, order: _n, ...rest } = properties as Record<string, unknown>;
  return Object.fromEntries(Object.entries(rest).filter(([key]) => !/^\$|^tl$/.test(key)));
});
const pass = () => act(() => { vi.advanceTimersByTime(2000); });
const open = () => step(
  { type: 'FILE_LOAD_STARTED' },
  { type: 'FILE_INITIALIZED', file: FILE, restored: false, elements: [], past: [], carried: {}, brush: state.tool.brush, activeColor: '#fff', activeBlurStrength: state.tool.activeBlurStrength } as RedactAction,
  { type: 'DOCUMENT_READY', pdfDocument: null as never, numPages: 3 },
  { type: 'FILE_LOADED' },
);

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-01-01T10:00:00Z') });
  vi.stubEnv('PUBLIC_ANALYTICS_HOST', 'https://e.example.test');
  vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
  resetSinkForTests();
  setReportingEnabledForTests(true);
  recorder = installBeaconRecorder();
  root = document.createElement('div');
  function Probe() {
    heard = useRedactState();
    state = heard.state;
    commands = useRedactCommands<RedactElement>({
      elements: state.edits.elements, registerUndo: () => {}, describeUpdate: (kind) => kind,
      commit: (commit) => heard.dispatch({ type: 'EDIT_COMMITTED', ...commit }),
    });
    return null;
  }
  act(() => render(<Probe />, root));
});
afterEach(() => {
  act(() => render(null, root));
  recorder.restore();
  setReportingEnabledForTests(false);
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('what a person did in Redact', () => {
  it('says each edit plainly, with the marks then on the file', async () => {
    open();
    heard.log.know(FILE, IDS);
    step({ type: 'TOOL_ARMED', tool: 'blur', locked: false }, { type: 'NOTED', did: { action: 'draw_nothing', kind: 'blur' } });
    act(() => commands.add([box('a')], { type: 'ADD_BLUR', description: '' }));
    act(() => commands.add([box('s', { type: 'whiteoutStroke' })], { type: 'ADD_STROKE', description: '' }));
    act(() => commands.add([box('f'), box('g')], { type: 'FIND_AND_REDACT', description: '' }));
    act(() => commands.update('a', [{ id: 'a', changes: { left: 9 } }]));
    act(() => commands.remove(new Set(['f', 'g']), { type: 'REMOVE_FIND_SET', description: '', pageIndex: 0 }));
    act(() => commands.remove(new Set(['a', 's']), { type: 'CLEAR_PAGE', description: '', pageIndex: 0 }));
    pass();
    expect(await done()).toEqual([
      { action: 'open_file', pages: '2_10', size: 'under_1mb', marks: 0 },
      { action: 'pick_type', kind: 'blur', marks: 0 },
      { action: 'draw_nothing', kind: 'blur', marks: 0 },
      { action: 'add', by: 'hand', kind: 'blur', way: 'box', count: 1, marks: 1 },
      { action: 'add', by: 'hand', kind: 'whiteout', way: 'brush', count: 1, marks: 2 },
      { action: 'add', by: 'find', kind: 'blur', way: 'box', count: 2, marks: 4 },
      { action: 'change', what: 'move', count: 1, marks: 4 },
      { action: 'remove', as: 'find', kind: 'blur', way: 'box', count: 2, marks: 2 },
      { action: 'remove', as: 'page', kind: 'mixed', way: 'mixed', count: 2, marks: 0 },
    ]);
  });

  it('tells two undos before a render apart, and says nothing when there is nothing to undo', async () => {
    open();
    heard.log.know(FILE, IDS);
    act(() => commands.add([box('a')], { type: 'ADD_BLUR', description: '' }));
    act(() => commands.update('a', [{ id: 'a', changes: { width: 9 } }]));
    step({ type: 'UNDO' }, { type: 'UNDO' }, { type: 'UNDO' }, { type: 'REDO' });
    pass();
    expect((await done()).slice(3)).toEqual([
      { action: 'undo', of: 'change', count: 1, marks: 1 },
      { action: 'undo', of: 'add', count: 1, marks: 0 },
      { action: 'redo', of: 'add', count: 1, marks: 1 },
    ]);
  });

  it('says why no file came, and nothing of a save that was not under way', async () => {
    const copy = { blob: new Blob([]), name: 'secret-name.pdf' };
    open();
    heard.log.know(FILE, IDS);
    const making: RedactAction = { type: 'EXPORT_STARTED', ...said };
    step({ type: 'SAVE_ASKED', asking: { action: 'download', at: 'page' } });
    step({ type: 'EXPORT_OUTDATED', ...said });
    step(making, { type: 'EXPORT_OUTDATED', ...said }, making, { type: 'EXPORT_FAILED', detail: 'secret', ...said });
    step(making, { type: 'EXPORT_MADE', copy }, { type: 'EXPORT_HELD', copy, action: 'download', ...said });
    pass();
    expect((await done()).slice(1)).toEqual([
      { action: 'press_download', to: 'download', asked: true, marks: 0 },
      { action: 'no_file', why: 'edited', marks: 0 },
      { action: 'no_file', why: 'error', marks: 0 },
      { action: 'no_file', why: 'check', marks: 0 },
    ]);
  });
});

describe('how it is sent', () => {
  it('goes under the browser with the document beside it, stamped when it happened, in one request', async () => {
    open();
    vi.advanceTimersByTime(700);
    act(() => commands.add([box('a')], { type: 'ADD_BLUR', description: '' }));
    pass();
    expect(recorder.calls).toHaveLength(0); // the ids are not made yet
    heard.log.know(FILE, IDS);
    pass();
    expect(recorder.calls).toHaveLength(1);
    const sent = await facts() as (Awaited<ReturnType<typeof facts>>[number] & { timestamp: string; distinct_id: string })[];
    expect(sent.map(({ timestamp }) => timestamp)).toEqual(['2027-01-01T10:00:00.000Z', '2027-01-01T10:00:00.700Z']);
    expect(sent.map(({ distinct_id }) => distinct_id)).toEqual([IDS.browser, IDS.browser]);
    expect(sent[1].properties).toMatchObject({ tool: 'redact', document: IDS.document, order: 2, $geoip_disable: true });
    expect(sent[1].properties).toHaveProperty('device');
    expect(JSON.stringify(sent)).not.toContain('secret');
  });

  it('says the old-browser notice was seen, also when the file never opens', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has one user agent.
    const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 6.1; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36');
    const sent = recorder.next();
    open();
    await sent;
    agent.mockRestore();
    expect(await done()).toEqual([{ action: 'see_old_browser_notice', browser: 'Chrome', marks: 0 }]);
    expect((await facts())[0]!.properties).not.toHaveProperty('document');
  });

  it('says no notice on an old iPhone, and its iOS version with the file it opened', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has one user agent.
    const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1');
    open();
    heard.log.know(FILE, IDS);
    pass();
    agent.mockRestore();
    expect((await facts()).map(({ properties }) => properties)).toMatchObject([{ action: 'open_file', order: 1, ios_version: '17.5' }]); // a notice would have taken order 1
  });

  it('waits in the page while offline, and leaves the kept list alone', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom is always online.
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    open();
    heard.log.know(FILE, IDS);
    pass();
    heard.log.flush();
    expect(recorder.calls).toHaveLength(0);
    expect(localStorage.getItem('pdkef:unsent-events')).toBeNull();
    online.mockRestore();
    window.dispatchEvent(new Event('online'));
    pass();
    expect(await done()).toEqual([{ action: 'open_file', pages: '2_10', size: 'under_1mb', marks: 0 }]);
  });

  it('keeps them on the device when the page is about to go while offline, as after a Clear', () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom is always online.
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    open();
    heard.log.know(FILE, IDS);
    sendTogether(() => heard.log.flush(true));
    online.mockRestore();
    expect(localStorage.getItem('pdkef:unsent-events')).toContain('open_file');
    localStorage.removeItem('pdkef:unsent-events');
  });

  it('splits a long list over requests and stops at the page cap', async () => {
    open();
    heard.log.know(FILE, IDS);
    for (let i = 0; i < MAX_ACTIONS + 5; i += 1) heard.log.note(FILE, { action: 'hide_page' }, 0);
    for (let i = 0; i < MAX_ACTIONS / 50 + 2; i += 1) pass();
    expect(await facts()).toHaveLength(MAX_ACTIONS);
    expect(Math.max(...recorder.calls.map(({ blob }) => blob.size))).toBeLessThan(64 * 1024);
  });
});
