// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSinkForTests } from '#lib/telemetry/analyticsSink.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../../../test/support/beaconRecorder.ts';
import type { SaveTimings } from './exportTrace.ts';
import { MAX_SAVE_EVENTS, reportSave, resetSaveEventsForTests } from './saveEvent.ts';

const save = (rest: Partial<SaveTimings> = {}): SaveTimings =>
  ({ ms: { load: 100, open: 200, draw: 1500, render: 1400, finish: 100 }, bytes: 7_654_321, pages: 137, covered: 3, canvasMp: 3.1, boxes: 73, marked: 12, blur: true, deleted: false, pictures: false, hidden: false, ...rest });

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
      memory: 'up_to_8gb', blur: true, deleted: false, hidden: false,
    });
  });

  it('splits the saves over 4 seconds, and leaves out a memory the browser does not tell', async () => {
    for (const checkMs of [5000, 20_000, 70_000]) reportSave(save(), checkMs, undefined);
    expect((await sent()).map(({ properties }) => [properties.took, properties.slowest, 'memory' in properties]))
      .toEqual([['le10s', 'check', false], ['le30s', 'check', false], ['gt60s', 'check', false]]);
  });

  it('stops at the cap of a page load, and never throws', () => {
    for (let i = 0; i < MAX_SAVE_EVENTS + 5; i += 1) reportSave(save(), 0);
    expect(recorder.calls).toHaveLength(MAX_SAVE_EVENTS);
    resetSaveEventsForTests();
    expect(() => reportSave(null as never, 0)).not.toThrow();
  });
});
