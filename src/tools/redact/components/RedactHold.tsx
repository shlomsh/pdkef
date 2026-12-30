import { formatMessage } from '#lib/text/formatMessage.ts';
import FeedbackLink from '#shell/feedback/FeedbackLink.tsx';
import { feedbackWords } from '#shell/feedback/feedbackMessages.ts';
import styles from './RedactHold.module.css';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import type { HeldAction } from '../lib/saveStep.ts';
import type { RedactDetails } from '../hooks/useRedactDetails.ts';
import type useRedactExport from '../hooks/useRedactExport.ts';
import { holdLines, pointAtLines } from '../lib/checkHold.ts';

interface RedactHoldProps {
  action: HeldAction;
  /** What was found, as holdLines (checkHold.ts) words it. */
  lines: readonly string[];
  more: number;
  /** What Fix it can do, what it leaves for the person (`pointAt`), and anything else it can't answer. */
  fix: NonNullable<RedactDetails['held']>['fix'];
  onFix(): void;
  onAnyway(): void;
}

/**
 * PDK-179: the check found the copy wrong before it left the page. Says what, offers Fix it first, and
 * keeps the person's final say with the way on named for what they asked (Download, Share, Use it anyway).
 * Last and quiet, a way to tell the team, since the check itself can be wrong (PDK-299).
 */
function RedactHold({ action, lines, more, fix, onFix, onAnyway }: RedactHoldProps) {
  const t = useRedactMessages();
  const canFix = Object.values(fix.counts).some((count) => count > 0);
  return (
    <section class={styles.hold} aria-label={t.checkLabel} data-redact-hold={action}>
      <p class={styles.lead}>{t.hold.lead}</p>
      <ul class={styles.lines}>
        {lines.map((line) => <li key={line}>{line}</li>)}
      </ul>
      {more > 0 && <p class={styles.note}>{formatMessage(t.hold.more, { count: more })}</p>}
      {pointAtLines(fix.pointAt, t).map((line) => <p key={line} class={styles.note} data-redact-hold-point-at>{line}</p>)}
      {fix.otherGaps && <p class={styles.note} data-redact-hold-cannot-fix>{t.hold.cannotFix}</p>}
      <div class={styles.actions}>
        {canFix && <button type="button" class={styles.fix} onClick={onFix} data-redact-hold-fix>{t.hold.fix}</button>}
        <button type="button" class={styles.anyway} onClick={onAnyway} data-redact-hold-anyway>{t.hold.anyway[action]}</button>
      </div>
      {canFix && <p class={styles.after}>{t.hold.fixNote}</p>}
      <FeedbackLink tool="redact" moment="error" className={styles.tell}>{feedbackWords().held}</FeedbackLink>
    </section>
  );
}

/** The hold for a copy that came out wrong. */
export function HeldCopy({ held: { action, outcome, survived, fix }, exp, fixHeld, followFix }: {
  held: NonNullable<RedactDetails['held']>;
  exp: Pick<ReturnType<typeof useRedactExport>, 'answerHold'>;
  fixHeld: RedactDetails['fixHeld'];
  followFix: () => void;
}) {
  const t = useRedactMessages();
  const { lines, more } = holdLines(outcome, survived, t);
  return (
    <RedactHold
      action={action}
      lines={lines}
      more={more}
      fix={fix}
      onFix={() => {
        followFix();
        exp.answerHold({ kind: 'fix', result: fixHeld(action) });
      }}
      onAnyway={() => exp.answerHold({ kind: 'anyway' })}
    />
  );
}
