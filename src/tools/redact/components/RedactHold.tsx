import { formatMessage } from '#lib/text/formatMessage.ts';
import styles from './RedactHold.module.css';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import type { HeldAction, RedactState } from '../state/redactState.ts';
import type { RedactDetails } from '../hooks/useRedactDetails.ts';
import type useRedactExport from '../hooks/useRedactExport.ts';
import { holdLines, pointAtLines } from '../lib/checkHold.ts';

interface RedactHoldProps {
  action: HeldAction;
  /** What was found, as holdLines (checkHold.ts) words it. */
  lines: readonly string[];
  more: number;
  /** Whether Fix it can do anything, what it leaves for the person (`pointAt`), and anything else it can't answer. */
  fix: { can: boolean; complete: boolean; otherGaps: boolean; pointAt: ReadonlyArray<{ label: string; pageIndex: number }> } | null;
  onFix(): void;
  onAnyway(): void;
}

/**
 * PDK-179: the check found something in the copy before it left the page. Says what, offers Fix it first, and
 * keeps the person's final say with the way on named for what they asked (Download, Share, Use it anyway).
 */
function RedactHold({ action, lines, more, fix, onFix, onAnyway }: RedactHoldProps) {
  const t = useRedactMessages();
  const canFix = fix?.can === true;
  return (
    <section class={styles.hold} aria-label={t.checkLabel} data-redact-hold={action}>
      <p class={styles.lead}>{t.hold.lead}</p>
      <ul class={styles.lines}>
        {lines.map((line) => <li key={line}>{line}</li>)}
      </ul>
      {more > 0 && <p class={styles.note}>{formatMessage(t.hold.more, { count: more })}</p>}
      {fix && pointAtLines(fix.pointAt, t).map((line) => <p key={line} class={styles.note} data-redact-hold-point-at>{line}</p>)}
      {fix?.otherGaps && <p class={styles.note} data-redact-hold-cannot-fix>{t.hold.cannotFix}</p>}
      <div class={styles.actions}>
        {canFix && <button type="button" class={styles.fix} onClick={onFix} data-redact-hold-fix>{t.hold.fix}</button>}
        <button type="button" class={styles.anyway} onClick={onAnyway} data-redact-hold-anyway>{t.hold.anyway[action]}</button>
      </div>
      {canFix && <p class={styles.after}>{t.hold.fixNote}</p>}
    </section>
  );
}

/** The hold for the island's own state: null unless the check is holding a copy. */
export function heldCopy({ state, exp, details, followFix }: { state: RedactState; exp: ReturnType<typeof useRedactExport>; details: RedactDetails; followFix: () => void }) {
  const { held } = state.finish;
  const check = details.savedCheck.state;
  if (!held || check.status !== 'done') return null;
  return { held, outcome: check.outcome, survived: details.savedCheck.detailsSurvived, fix: details.fix, exp, details, followFix };
}

export function HeldCopy({ copy }: { copy: NonNullable<ReturnType<typeof heldCopy>> }) {
  const t = useRedactMessages();
  const { held, outcome, survived, fix, exp, details, followFix } = copy;
  const { lines, more } = holdLines(outcome, survived, t);
  return (
    <RedactHold
      action={held}
      lines={lines}
      more={more}
      fix={fix}
      onFix={() => {
        followFix();
        exp.answerHold({ kind: 'fix', result: details.fixHeld(held) });
      }}
      onAnyway={() => exp.answerHold({ kind: 'anyway' })}
    />
  );
}
