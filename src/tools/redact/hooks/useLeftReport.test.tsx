import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useLeftReport from './useLeftReport.ts';
import { initialRedactStateFromPreferences } from '../lib/initialRedactState.ts';
import type { RedactElement } from '../lib/redactElements.ts';
import type { RedactState } from '../state/redactState.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { resetUsageEventsForTests } from '#lib/telemetry/productAnalytics.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../../../test/support/beaconRecorder.ts';
import { eventsFrom, SINK_HOST } from '../../../test/support/sinkEvents.ts';

const mark = (id: string, type: RedactElement['type'] = 'blackout') => ({ id, pageIndex: 0, type, left: 1, top: 1, width: 5, height: 5 }) as unknown as RedactElement;
const copy = { blob: new Blob([]), name: 'copy.pdf' };

describe('useLeftReport', () => {
  let root: HTMLElement;
  let rec: BeaconRecorder;
  let state: RedactState;

  function Probe() {
    useLeftReport(state, () => {});
    return null;
  }
  const show = (patch: Partial<RedactState> = {}) => {
    state = { ...state, ...patch };
    act(() => render(<Probe />, root));
  };
  const open = (name = 'secret-name.pdf') => show({
    document: { ...state.document, file: new File([], name), status: 'editing' }, edits: { ...state.edits, elements: [] }, save: { at: 'idle' }, asking: null,
  });
  const marks = (...elements: RedactElement[]) => show({ edits: { ...state.edits, elements } });
  const visibility = (value: 'hidden' | 'visible') => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a real tab switch does not exist in jsdom; restoreAllMocks undoes it
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(value);
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const leave = () => { visibility('hidden'); visibility('visible'); };
  const sent = async () => eventsFrom(await rec.bodies()).filter(({ name }) => name === 'tool_left').map(({ properties: { tool: _tool, first: _first, ...rest } }) => rest);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['performance'] });
    vi.stubEnv('PUBLIC_ANALYTICS_HOST', SINK_HOST);
    vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
    resetUsageEventsForTests();
    setReportingEnabledForTests(true);
    rec = installBeaconRecorder();
    root = document.createElement('div');
    state = initialRedactStateFromPreferences();
  });
  afterEach(() => {
    act(() => render(null, root));
    rec.restore();
    setReportingEnabledForTests(false);
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('sends nothing without a file', async () => {
    show();
    leave();
    expect(await sent()).toEqual([]);
  });

  it('says how far the work got, how much is marked and with what', async () => {
    open();
    leave();
    show({ tool: { ...state.tool, activeStyle: 'blur' } });
    leave();
    marks(mark('a', 'blur'), mark('b', 'blurStroke' as RedactElement['type']));
    leave();
    marks(mark('a', 'blur'), mark('b', 'delete'));
    leave();
    expect(await sent()).toEqual([
      { reached: 'opened', marks: '0', stay: 'le10s' },
      { reached: 'armed', marks: '0', stay: 'le10s' },
      { reached: 'marked', marks: '2_5', kind: 'blur', stay: 'le10s' },
      { reached: 'marked', marks: '2_5', kind: 'mixed', stay: 'le10s' },
    ]);
  });

  it('tells a file whose pages never showed from an opened one', async () => {
    show({ document: { ...state.document, file: new File([], 'a.pdf'), status: 'loading' } });
    leave();
    expect(await sent()).toMatchObject([{ reached: 'chosen' }]);
  });

  it('keeps the furthest step when the marks are taken back', async () => {
    open();
    marks(mark('a'));
    marks();
    leave();
    expect(await sent()).toEqual([{ reached: 'marked', marks: '0', stay: 'le10s' }]);
  });

  it('tells the question before a save, a save under way and a saved copy apart', async () => {
    open();
    marks(mark('a'));
    show({ asking: { at: 'page', action: 'download' } as RedactState['asking'] });
    leave();
    show({ asking: null, save: { at: 'making' } });
    leave();
    show({ save: { at: 'saved', copy, anyway: null } });
    leave();
    show({ save: { at: 'idle' } });
    leave();
    expect((await sent()).map(({ reached }) => reached)).toEqual(['asked', 'pressed', 'saved']);
  });

  it('starts over with another file', async () => {
    open();
    marks(mark('a'));
    leave();
    open('another.pdf');
    leave();
    open('a third.pdf');
    leave();
    // The third says the same as the second, and is still told: it is another file.
    expect(await sent()).toMatchObject([{ reached: 'marked' }, { reached: 'opened', marks: '0' }, { reached: 'opened', marks: '0' }]);
  });

  it('counts only the time the page was in view, and repeats nothing that did not change', async () => {
    open();
    vi.advanceTimersByTime(20_000);
    visibility('hidden');
    vi.advanceTimersByTime(3_600_000);
    visibility('visible');
    leave();
    vi.advanceTimersByTime(20_000);
    leave();
    expect((await sent()).map(({ stay }) => stay)).toEqual(['le30s', 'le2m']);
  });

  it('stops at ten in a page load', async () => {
    open();
    for (let i = 0; i < 15; i++) {
      marks(...(i % 2 ? [mark('a')] : []));
      leave();
    }
    expect(await sent()).toHaveLength(10);
  });

  it('carries nothing of the file', async () => {
    open();
    marks(mark('a'));
    leave();
    expect(await sent()).toHaveLength(1);
    expect(JSON.stringify(await rec.bodies())).not.toContain('secret-name');
  });
});
