import type { ComponentChildren } from 'preact';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import DoneStrip from '#shell/DoneStrip.tsx';
import { DoneHandoffs, DoneResult } from './RedactDone.tsx';
import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';
import type { PictureType } from '../lib/pictureType.ts';
import type { FinishFacts } from '../lib/finishState.ts';

export interface RedactDoneStripProps {
  facts: FinishFacts;
  handoffBusy: boolean;
  handoffFailed: boolean;
  onHandoff(tool: RedactHandoffTarget): void;
  onClose(): void;
  /** RED-77: the picture opened (exp.picture), or null for a PDF. */
  picture?: PictureType | null;
  /** PDK-204: the repeats in plain sight (RepeatsNote), right under the result. */
  repeats?: ComponentChildren;
  /** The rating row slot, rendered under the hand-offs. */
  children?: ComponentChildren;
}

/** The done state pinned under the toolbar: result, next tools, then feedback. */
export default function RedactDoneStrip({ facts, handoffBusy, handoffFailed, onHandoff, onClose, picture = null, repeats = null, children }: RedactDoneStripProps) {
  const t = useRedactMessages();
  return (
    <DoneStrip label={t.doneStripLabel} closeLabel={t.doneStripClose} onClose={onClose} data-redact-done-strip>
      <DoneResult facts={facts} live={false} />
      {repeats}
      <DoneHandoffs fileSize={facts.fileSize} busy={handoffBusy} failed={handoffFailed} onHandoff={onHandoff} picture={picture} />
      {children}
    </DoneStrip>
  );
}
