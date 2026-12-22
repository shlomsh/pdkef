import type { ComponentChildren } from 'preact';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import DoneStrip from '#shell/DoneStrip.tsx';
import { DoneHandoffs, DoneResult } from './RedactDone.tsx';
import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';
import type { PictureType } from '../lib/pictureType.ts';
import type { CheckResult } from '../lib/checkResult.ts';
import type { FinishFacts } from '../lib/finishState.ts';
import noteStyles from './RepeatsNote.module.css';
import styles from './RedactDoneStrip.module.css';

export interface RedactDoneStripProps {
  facts: FinishFacts;
  handoffBusy: boolean;
  handoffFailed: boolean;
  onHandoff(tool: RedactHandoffTarget): void;
  onClose(): void;
  /** RED-77: the picture opened (exp.picture), or null for a PDF. */
  picture?: PictureType | null;
  /** PDK-185: what the check of this copy found, right under the Saved line. */
  result?: CheckResult | null;
  /** Goes to the check, for a result that says something is listed there. */
  onShowCheck(): void;
  /** PDK-204: the repeats in plain sight (RepeatsNote), under the result. */
  repeats?: ComponentChildren;
}

/** The done state pinned under the toolbar: what was saved, what the check found, then the next tools (not on a phone, where they are under the pages). */
export default function RedactDoneStrip({ facts, handoffBusy, handoffFailed, onHandoff, onClose, picture = null, result = null, onShowCheck, repeats = null }: RedactDoneStripProps) {
  const t = useRedactMessages();
  return (
    <DoneStrip label={t.doneStripLabel} closeLabel={t.doneStripClose} onClose={onClose} className={styles.message} data-redact-done-strip>
      <DoneResult facts={facts} live={false} pagesClass={styles.pages}>
        {result && (
          <div class={styles.found} data-redact-check-result={result.kind}>
            <p class={result.kind === 'look' ? styles.look : styles.said}>{result.text}</p>
            {result.kind === 'look' && <button type="button" class={noteStyles.quiet} onClick={onShowCheck} data-redact-show-check>{t.look.show}</button>}
          </div>
        )}
      </DoneResult>
      {repeats}
      <div class={styles.next}>
        <DoneHandoffs fileSize={facts.fileSize} busy={handoffBusy} failed={handoffFailed} onHandoff={onHandoff} picture={picture} />
      </div>
    </DoneStrip>
  );
}
