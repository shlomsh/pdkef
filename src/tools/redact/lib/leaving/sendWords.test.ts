// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../../../../test/support/beaconRecorder.ts';
import { sendWords } from './sendWords.ts';

let recorder: BeaconRecorder;
beforeEach(() => { setReportingEnabledForTests(true); recorder = installBeaconRecorder(); });
afterEach(() => { recorder.restore(); setReportingEnabledForTests(false); });

it('hands over real words, and says when they are not', async () => {
  expect(sendWords('hhhh')).toBe('unclear');
  expect(sendWords('the box moved')).toBe('sent');
  expect(await recorder.bodies()).toHaveLength(1);
});
