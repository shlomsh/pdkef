import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installBeaconRecorder, type BeaconRecorder } from '../test/support/beaconRecorder.ts';
import { http, HttpResponse } from 'msw';
import { answerNetwork, server } from '../test/support/network.ts';
import { POST } from '../../api/report.ts';
import { reportRating, reportRatingComment } from '#lib/telemetry/ratingReport.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';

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

const stored = (commands: unknown[][]) => commands.filter(([name]) => name === 'HINCRBY' || name === 'RPUSH');

beforeEach(() => {
  pipelineCommands = [];
  server.use(http.post('https://store.invalid/pipeline', async ({ request }) => {
    pipelineCommands.push(...((await request.clone().json()) as unknown[][]));
    return HttpResponse.json([{ result: 2 }, { result: 1 }]);
  }));
  process.env.KV_REST_API_URL = 'https://store.invalid';
  process.env.KV_REST_API_TOKEN = 'test-token';
  recorder = installBeaconRecorder();
  setReportingEnabledForTests(true);
});

afterEach(() => {
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  setReportingEnabledForTests(false);
  recorder.restore();
});

describe('what the browser sends is what the endpoint stores (DEBT-44)', () => {
  it('a rating sent through the beacon is counted and recorded', async () => {
    expect(reportRating('merge', 5)).toBe(true);
    const commands = stored(await deliver());
    expect(commands.map(([name, key]) => [name, key])).toEqual([['HINCRBY', 'rating:merge'], ['RPUSH', 'rating:entries']]);
    expect(commands[0]).toEqual(['HINCRBY', 'rating:merge', '5', 1]);
    expect(JSON.parse(String(commands[1][2]))).toMatchObject({ tool: 'merge', stars: 5 });
  });

  it('a comment sent through the beacon is recorded and counts no star', async () => {
    expect(reportRatingComment('sign', 4, 'works really well')).toBe(true);
    const commands = stored(await deliver());
    expect(commands.map(([name, key]) => [name, key])).toEqual([['RPUSH', 'rating:entries']]);
    expect(JSON.parse(String(commands[0][2]))).toMatchObject({ tool: 'sign', stars: 4, comment: 'works really well' });
  });
});
