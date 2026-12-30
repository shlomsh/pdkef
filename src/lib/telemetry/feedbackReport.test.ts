// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fillStorage } from '../../test/support/fullStorage.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../../test/support/beaconRecorder.ts';
import { setReportingEnabledForTests } from './errorReport.ts';
import { feedbackDetails, INVITED_AT_KEY, mayInvite, sendFeedback } from './feedbackReport.ts';
import { MAX_FEEDBACK_WORDS } from './feedbackSchema.ts';
import { noteEvent, resetTimelineForTests } from './timeline.ts';

describe('private feedback in the browser (PDK-299)', () => {
  let beacons: BeaconRecorder;
  beforeEach(() => {
    beacons = installBeaconRecorder();
    setReportingEnabledForTests(true);
    resetTimelineForTests();
    localStorage.clear();
  });
  afterEach(() => {
    setReportingEnabledForTests(false);
    beacons.restore();
    vi.restoreAllMocks();
  });
  const sent = async () => JSON.parse(await beacons.calls[0]!.blob.text()).properties;

  it('fills in the device and the last steps, and sends exactly what it showed', async () => {
    noteEvent('add_files', 3000);
    noteEvent('undo', 9000);
    const details = feedbackDetails();
    expect(details.facts).toMatchObject({ screen: `${innerWidth}x${innerHeight}`, online: 'true' });
    expect(details.steps).toEqual(['3s add_files', '9s undo']);
    expect(sendFeedback('redact', 'leaving', 'thought', ' Hard to aim ', details)).toBe(true);
    expect(await sent()).toEqual({ kind: 'thought', tool: 'redact', moment: 'leaving', words: 'Hard to aim', ...details });
  });

  it('gives up the oldest steps, never the words, when a long message would not fit', async () => {
    const steps = Array.from({ length: 40 }, (_, i) => `${i}s ${'s'.repeat(60)}`);
    const words = 'מ'.repeat(MAX_FEEDBACK_WORDS);
    expect(sendFeedback('sign', 'error', 'problem', words, { facts: {}, steps })).toBe(true);
    expect(await sent()).toMatchObject({ words, steps: steps.slice(-10) });
  });

  it('says it did not go when the device is offline', () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser that reports it is offline cannot be put in that state on cue
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(sendFeedback('sign', 'error', 'problem', '', { facts: {}, steps: [] })).toBe(false);
  });

  it('leaves whoever has just written alone for 14 days, however long ago the last invitation was', () => {
    const now = Date.now();
    const day = 864e5;
    expect(mayInvite(now - 13 * day)).toBe(true);
    sendFeedback('sign', 'button', 'problem', '', { facts: {}, steps: [] });
    expect(mayInvite(now + 2 * day)).toBe(false);
    expect(mayInvite(now + 15 * day)).toBe(true);
  });

  it('invites once in 14 days, and never where it cannot remember', () => {
    const day = 864e5;
    expect(mayInvite(100 * day)).toBe(true);
    expect(mayInvite(113 * day)).toBe(false);
    expect(mayInvite(114 * day)).toBe(true);
    localStorage.removeItem(INVITED_AT_KEY);
    fillStorage(localStorage);
    expect(mayInvite(200 * day)).toBe(false);
  });
});
