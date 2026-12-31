import type { ComponentChildren } from 'preact';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import DoneStrip from '#shell/DoneStrip.tsx';
import { DoneHandoffs, DoneResult } from './RedactDone.tsx';
import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';
import type { PictureType } from '../lib/pictureType.ts';
import type { FinishFacts } from '../lib/finishState.ts';
import styles from './RedactDoneStrip.module.css';

export interface RedactDoneStripProps {
  facts: FinishFacts;
  handoffBusy: boolean;
  handoffFailed: boolean;
  onHandoff(tool: RedactHandoffTarget): void;
  onClose(): void;
  /** Where the words still are (SaveNote). */
  note?: ComponentChildren;
  /** RED-77: the picture opened (exp.picture), or null for a PDF. */
  picture?: PictureType | null;
}

/** The done state pinned under the toolbar: what was saved, then the next tools (not on a phone, where they are under the pages). */
export default function RedactDoneStrip({ facts, handoffBusy, handoffFailed, onHandoff, onClose, note = null, picture = null }: RedactDoneStripProps) {
  const t = useRedactMessages();
  return (
    <DoneStrip label={t.doneStripLabel} closeLabel={t.doneStripClose} onClose={onClose} saved className={styles.message} data-redact-done-strip>
      <DoneResult facts={facts} live={false} />
      {note}
      <div class={styles.next}>
        <DoneHandoffs fileSize={facts.fileSize} busy={handoffBusy} failed={handoffFailed} onHandoff={onHandoff} picture={picture} />
      </div>
    </DoneStrip>
  );
}
