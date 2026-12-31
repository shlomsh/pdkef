// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { resetSinkForTests } from '#lib/telemetry/analyticsSink.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../../../test/support/beaconRecorder.ts';
import type { SaveTimings } from './exportTrace.ts';
import { PRE_WARM_POLICY } from './preWarmPolicy.ts';
import { exportTrace } from './exportTrace.ts';
import { MAX_SAVE_EVENTS, reportSave, reportUnfinishedSave, resetSaveEventsForTests } from './saveEvent.ts';
import { noteDrawnAhead, notePicturesKept, resetWorkAhead } from './workAhead.ts';

const save = (rest: Partial<SaveTimings> = {}): SaveTimings =>
  ({ ms: { load: 100, open: 200, draw: 1500, render: 1400, finish: 100 }, phases: {}, drawn: [], bytes: 7_654_321, pages: 137, covered: 3, canvasMp: 3.1, boxes: 73, marked: 12, blurs: 70, solids: 3, reused: { covered: 0, blurs: 0, solids: 0 }, ahead: { covered: 0, blurs: 0, solids: 0 }, pageMs: null, blur: true, deleted: false, pictures: false, hidden: false, ...rest });

describe('reportSave', () => {
  let recorder: BeaconRecorder;
  const sent = async () => (await recorder.bodies()) as { event: string; properties: Record<string, unknown> }[];
  beforeEach(() => {
    recorder = installBeaconRecorder();
    setReportingEnabledForTests(true);
    resetSinkForTests();
    resetSaveEventsForTests();
    vi.stubEnv('PUBLIC_ANALYTICS_HOST', 'https://e.example.test');
    vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
  });
  afterEach(() => {
    setReportingEnabledForTests(false);
    vi.unstubAllEnvs();
    recorder.restore();
  });

  it('says how long a fast save took and what there was to do, in bands only', async () => {
    reportSave(save(), 300, 8);
    const [{ event, properties }] = await sent();
    expect(event).toBe('tool_save');
    const { device: _device, os: _os, browser: _browser, ref: _ref, ...own } = properties;
    expect(Object.fromEntries(Object.entries(own).filter(([key]) => !key.startsWith('$')))).toEqual({
      tool: 'redact', took: 'le2.5s', slowest: 'draw', size: 'under_10mb', pages: '51_200', marked_pages: '11_20', elements: '51_200',
      memory: 'up_to_8gb', blur: true, deleted: false, hidden: false, reused_pages: '0',
      policy: PRE_WARM_POLICY.version, predicted: expect.stringMatching(/^[lg][et]/), predicted_from: 'typical', pre_warm: expect.stringMatching(/^(yes|short|device|nothing)$/),
    });
  });

  it('predicts the next save from how long this one took, and says so', async () => {
    reportSave(save(), 60_000);
    reportSave(save(), 0);
    expect((await sent()).map(({ properties }) => [properties.predicted_from, properties.pre_warm])).toEqual([['typical', expect.anything()], ['last_save', 'yes']]);
  });

  it('counts pages drawn ahead apart, predicts the wait there would have been without them, and learns no speed from them', async () => {
    const long = { pages: 48, covered: 48, blurs: 48, solids: 0 };
    noteDrawnAhead(5000, true);
    notePicturesKept(20 * 1024 ** 2);
    onTestFinished(resetWorkAhead);
    reportSave(save({ ...long, ahead: { covered: 47, blurs: 47, solids: 0 } }), 0);
    reportSave(save(long), 0);
    const [{ properties }, next] = await sent();
    expect(properties).toMatchObject({ reused_pages: '0', ahead_used: '41_50', ahead_drawn: '1', ahead_ms: 'le10s', kept_size: 'under_25mb', pre_warm: 'yes' });
    expect(next.properties.predicted_from).toBe('typical');
    expect(next.properties).not.toHaveProperty('ahead_used');
  });

  it('learns nothing from a save the tab was hidden in', async () => {
    reportSave(save({ hidden: true }), 60_000);
    reportSave(save(), 0);
    expect((await sent())[1].properties.predicted_from).toBe('typical');
  });

  it.each([
    ['the export code that was still loading', { ms: { load: 60_000, draw: 1000 } }],
    ['a save with deletions, which has work of its own', { deleted: true, ms: { draw: 60_000 } }],
  ])('does not take %s for a slow computer', async (_, rest) => {
    reportSave(save(rest), 0);
    reportSave(save({ pages: 11, covered: 11, blurs: 30, solids: 0 }), 0);
    expect((await sent())[1].properties.pre_warm).toBe('short');
  });

  it('expects only the drawing of what was not used again, and learns nothing from that save', async () => {
    reportSave(save({ covered: 100, blurs: 500, solids: 0, reused: { covered: 99, blurs: 499, solids: 0 } }), 60_000);
    reportSave(save(), 0);
    expect((await sent()).map(({ properties }) => [properties.reused_pages, properties.pre_warm, properties.predicted_from])).toEqual([['51_200', 'short', 'typical'], ['0', 'short', 'typical']]);
  });

  it('says how fast the pages on screen were drawn, once one was', async () => {
    reportSave(save({ pageMs: 40 }), 0);
    expect((await sent())[0].properties.page_ms).toBe('le50ms');
  });

  it('splits the saves over 4 seconds, and leaves out a memory the browser does not tell', async () => {
    for (const checkMs of [5000, 20_000, 70_000]) reportSave(save(), checkMs, undefined);
    expect((await sent()).map(({ properties }) => [properties.took, properties.slowest, 'memory' in properties]))
      .toEqual([['le10s', 'check', false], ['le30s', 'check', false], ['gt60s', 'check', false]]);
  });

  it('breaks only a save over 4 seconds down into its parts, and asks after the computer once the file has left', async () => {
    vi.useFakeTimers();
    const slow = () => save({ phases: { pages: 1900 } });
    reportSave(slow(), 2100);
    vi.runAllTimers();
    reportSave(slow(), 2101);
    reportSave(slow(), 2101);
    expect(recorder.calls).toHaveLength(3);
    vi.runAllTimers();
    vi.useRealTimers();
    const events = await sent();
    expect(events.map(({ event }) => event)).toEqual(['tool_save', 'tool_save', 'tool_save', 'tool_save_computer']);
    expect(events.map(({ properties }) => [properties.nth, (properties.breakdown as { total: number } | undefined)?.total]).slice(0, 3)).toEqual([[undefined, undefined], [2, 4001], [3, 4001]]);
    expect(events[3].properties).toMatchObject({ tool: 'redact', fixed_work: expect.any(Number) });
  });

  it('says where a save that failed or runs late had got to, and what took the time until then', async () => {
    let t = 0;
    const trace = exportTrace({ bytes: 1, pages: 3, elements: 1, marked: 1, pictures: false }, () => t);
    t = 40; trace.phase('parse');
    t = 940; reportUnfinishedSave(trace, 'failed');
    trace.built();
    t = 1000; reportUnfinishedSave(trace, 'late');
    trace.timings();
    reportUnfinishedSave(trace, 'failed');
    const events = await sent();
    expect(events.map(({ event }) => event)).toEqual(['tool_save_unfinished', 'tool_save_unfinished']);
    expect(events.map(({ properties }) => properties)).toMatchObject([
      { tool: 'redact', how: 'failed', at: 'parse', nth: 1, breakdown: { total: 940, load: 40, open: { parse: 900 } } },
      { how: 'late', at: 'check', nth: 2, breakdown: { total: 1000, check: { total: 60 } } },
    ]);
  });

  it('stops at the cap of a page load, and never throws', () => {
    for (let i = 0; i < MAX_SAVE_EVENTS + 5; i += 1) reportSave(save(), 0);
    expect(recorder.calls).toHaveLength(MAX_SAVE_EVENTS);
    resetSaveEventsForTests();
    expect(() => reportSave(null as never, 0)).not.toThrow();
  });
});
