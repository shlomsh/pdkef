/** What happened to Highlight's feedback card (PDK-310), said plainly as `tool_feedback_card` under the browser's id (docs/maintenance-telemetry.md). */
import { sendToSink } from '#lib/telemetry/analyticsSink.ts';
import { browserId } from '#lib/telemetry/browserTrail.ts';

/** It showed, with this many highlights made; the person closed it, went on with the work, or picked stars; words were sent after five. Never which stars or words. */
export type FeedbackCardFact =
  | { action: 'see'; made: number }
  | { action: 'leave'; how: 'close' | 'carry_on' | 'stars' }
  | { action: 'send_words'; hidden: boolean };

/** Goes at once, in the background, stamped with the moment it happened. Never rejects. */
export async function reportFeedbackCard(fact: FeedbackCardFact): Promise<void> {
  const at = new Date();
  try {
    sendToSink({ name: 'tool_feedback_card', properties: { ...fact, tool: 'highlight-pdf', $geoip_disable: true } }, at, await browserId());
  } catch {
    // expected: a browser that cannot make the id is not counted
  }
}
