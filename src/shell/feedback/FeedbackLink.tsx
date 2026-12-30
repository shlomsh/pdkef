import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { ToolId } from '#lib/app/toolIds.ts';
import type { FeedbackKind, FeedbackMomentName } from '#lib/telemetry/feedbackSchema.ts';
import FeedbackDialog from './FeedbackDialog.tsx';

/** A quiet way into the private form (PDK-299) from inside a message: the place that draws it gives the words and the look. Pressing it sends nothing. */
export default function FeedbackLink({ tool, moment, kind, className, tabIndex, ignore, children }: {
  tool: ToolId;
  moment: FeedbackMomentName;
  /** What the form starts on, when the words of the link already say it. */
  kind?: FeedbackKind;
  className: string;
  tabIndex?: number;
  /** True for a press that does not count, such as the tail of the tap that brought the link up. */
  ignore?: (event: Event) => boolean;
  children: ComponentChildren;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" class={className} tabIndex={tabIndex} aria-haspopup="dialog" onClick={(event) => { if (!ignore?.(event)) setOpen(true); }}>{children}</button>
      {open && <FeedbackDialog tool={tool} moment={moment} kind={kind} onClose={() => setOpen(false)} />}
    </>
  );
}
