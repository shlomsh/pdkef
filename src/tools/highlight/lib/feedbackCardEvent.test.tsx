import { render } from 'preact';
import { act } from 'preact/test-utils';
import { expect, it, vi } from 'vitest';
import { installBeaconRecorder } from '../../../test/support/beaconRecorder.ts';
import { browserId } from '#lib/telemetry/browserTrail.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { ENOUGH_HIGHLIGHTS, WORKED_MS } from '../hooks/useFeedbackMoment.ts';
import { reportFeedbackCard } from './feedbackCardEvent.ts';
import FeedbackCard from '../components/FeedbackCard.tsx';

// Alone in its file: an event waits for the browser's id, so one from an earlier test could land here.
it('the feedback card says that it showed and how it ended, under the id of the browser', async () => {
  vi.useFakeTimers();
  vi.stubEnv('PUBLIC_ANALYTICS_HOST', 'https://stats.example');
  vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
  const recorder = installBeaconRecorder();
  setReportingEnabledForTests(true);
  const container = document.body.appendChild(document.createElement('div'));
  try {
    const showed = recorder.next();
    act(() => render(<FeedbackCard file={new File([], 'lecture.pdf')} made={ENOUGH_HIGHLIGHTS} announce={() => {}} />, container));
    act(() => { vi.advanceTimersByTime(WORKED_MS); });
    await showed;
    const ended = recorder.next();
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());
    await ended;
    await reportFeedbackCard({ action: 'send_words', hidden: true });
    const event = { event: 'tool_feedback_card', distinct_id: await browserId() };
    expect(await recorder.bodies()).toMatchObject([
      { ...event, properties: { tool: 'highlight-pdf', action: 'see', made: ENOUGH_HIGHLIGHTS, $geoip_disable: true } },
      { ...event, properties: { tool: 'highlight-pdf', action: 'leave', how: 'close' } },
      { ...event, properties: { tool: 'highlight-pdf', action: 'send_words', hidden: true } },
    ]);
  } finally {
    act(() => render(null, container));
    setReportingEnabledForTests(false);
    recorder.restore();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  }
});
