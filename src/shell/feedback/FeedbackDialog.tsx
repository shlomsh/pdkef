import type { ToolId } from '#lib/app/toolIds.ts';
import type { FeedbackKind, FeedbackMomentName } from '#lib/telemetry/feedbackSchema.ts';
import FeedbackForm, { type FeedbackGuide } from './FeedbackForm.tsx';
import FeedbackWindow from './FeedbackWindow.tsx';

/** The private form in its window, over the tool it was opened from. */
export default function FeedbackDialog(props: { tool: ToolId; moment: FeedbackMomentName; kind?: FeedbackKind; guide?: FeedbackGuide; onClose: () => void }) {
  return <FeedbackForm {...props} Frame={FeedbackWindow} />;
}
