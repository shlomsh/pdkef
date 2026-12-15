// oxlint-disable landmines/colocated-tests -- the subject is the report contract with api/report.ts (landmines PR 33)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installBeaconRecorder, type BeaconRecorder } from '../test/support/beaconRecorder.ts';
import { http, HttpResponse } from 'msw';
import { answerNetwork, server } from '../test/support/network.ts';
import { POST } from '../../api/report.ts';
import { resetErrorReportingForTests, setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { beaconMaintenanceTransport, reportMaintenanceEvent } from '#lib/telemetry/maintenanceTelemetry.ts';
import { reportToolLifecycleEvent, resetUsageEventsForTests } from '#lib/telemetry/productAnalytics.ts';

// DEBT-44: the browser's real output, through the real endpoint. Each side has its own tests against
// the shared schemas; this one proves that what the browser sends is what the endpoint stores, so a
// change on one side cannot silently turn the other's traffic into nothing.

answerNetwork();

let recorder: BeaconRecorder;
let pipelineCommands: unknown[][] = [];

const deliver = async (): Promise<unknown[][]> => {
  for (const { url, blob } of recorder.calls.splice(0)) {
    expect(url).toBe('/api/report');
    await POST(new Request('https://pdkef.com/api/report', { method: 'POST', body: await blob.text() }));
  }
  return pipelineCommands;
};

const counted = (commands: unknown[][], prefix: string) =>
  commands.filter(([name, key]) => name === 'HINCRBY' && String(key).startsWith(prefix)).map(([, , field]) => field);

beforeEach(() => {
  pipelineCommands = [];
  server.use(http.post('https://store.invalid/pipeline', async ({ request }) => {
    pipelineCommands.push(...((await request.clone().json()) as unknown[][]));
    return HttpResponse.json([{ result: 2 }, { result: 1 }]);
  }));
  process.env.KV_REST_API_URL = 'https://store.invalid';
  process.env.KV_REST_API_TOKEN = 'test-token';
  recorder = installBeaconRecorder();
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's performance has no navigation entry (Node neither), and the build commit comes from its Server-Timing
  vi.spyOn(performance, 'getEntriesByType').mockImplementation(() => [{ serverTiming: [{ name: 'build', description: '08e10cf' }] }] as unknown as PerformanceEntryList);
  setReportingEnabledForTests(true);
  resetErrorReportingForTests();
  resetUsageEventsForTests();
});

afterEach(() => {
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  vi.restoreAllMocks();
  setReportingEnabledForTests(false);
  recorder.restore();
});

describe('what the browser sends is what the endpoint stores (DEBT-44)', () => {
  it('an sw_install failure sent through the beacon is counted under events:<day> (MEM-24)', async () => {
    reportMaintenanceEvent(
      { name: 'sw_install', properties: { outcome: 'failure', reason: 'root_mismatch', missed: '0' } },
      beaconMaintenanceTransport,
    );
    const commands = await deliver();
    expect(counted(commands, 'events:')).toEqual(['sw_install|failure|root_mismatch|0|other']);
    expect(counted(commands, 'rejects:')).toEqual([]);
  });

  it('a usage event is counted with its build', async () => {
    reportToolLifecycleEvent('tool_operation_failed', 'redact');
    expect(counted(await deliver(), 'usage:')).toEqual([
      'tool_operation_failed|redact|08e10cf',
      'pg:tool_operation_failed|redact|-|-|-|-',
    ]);
  });

  it('a first event with a source and a page view with a visit are counted with their pg field (DEBT-58)', async () => {
    const post = (properties: object, name: string) =>
      POST(new Request('https://pdkef.com/api/report', { method: 'POST', body: JSON.stringify({ name, properties }) }));
    await post({ tool: 'sign', build: '08e10cf', first: true, source: 'handoff', from: 'merge' }, 'tool_file_accepted');
    await post({ tool: 'sign', first: true, visit: 'week' }, 'tool_page_viewed');
    expect(counted(pipelineCommands, 'usage:')).toEqual([
      'tool_file_accepted|sign|08e10cf|handoff',
      'pg:tool_file_accepted|sign|handoff|merge|-|-',
      'tool_page_viewed|sign',
      'pg:tool_page_viewed|sign|-|-|-|week',
    ]);
  });
});
