import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { toolIdForPath } from '#lib/app/toolPath.ts';
import type { FeedbackTool } from '#lib/telemetry/feedbackSchema.ts';
import { withIslandBoundary } from '#lib/telemetry/IslandErrorBoundary.tsx';
import FeedbackForm, { type FeedbackFrameProps } from '#shell/feedback/FeedbackForm.tsx';
import FeedbackTop from '#shell/feedback/FeedbackTop.tsx';
import styles from '#shell/feedback/Feedback.module.css';

/** The tool a person pressed "Report a bug" on, from our own address they came from; `site` for any other page. */
function cameFrom(): FeedbackTool {
  if (!document.referrer) return 'site';
  const from = new URL(document.referrer);
  return (from.origin === location.origin && toolIdForPath(from.pathname)) || 'site';
}

function Card({ onClose: _, children, ...top }: FeedbackFrameProps) {
  const heading = useRef<HTMLHeadingElement | null>(null);
  const sent = top.crest === 'open';
  // The form is gone once it is sent, and the focus with it.
  useLayoutEffect(() => { if (sent) heading.current?.focus(); }, [sent]);
  return (
    <section class={styles.card} aria-labelledby="feedback-title">
      <FeedbackTop {...top} heading="h2" headingRef={heading} />
      {children}
    </section>
  );
}

/** The private form on a page of its own (PDK-299), for "Report a bug" where no tool is open. */
function FeedbackOnPage({ problem, home }: { problem: { lead: string; label: string }; home: string }) {
  const [tool] = useState(cameFrom);
  return <FeedbackForm tool={tool} moment="page" kind="problem" problem={problem} Frame={Card} onClose={() => location.assign(home)} />;
}

export default withIslandBoundary(FeedbackOnPage, 'FeedbackOnPage');
