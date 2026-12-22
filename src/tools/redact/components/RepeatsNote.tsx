import styles from './RepeatsNote.module.css';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import { repeatLines } from '../lib/checkHold.ts';
import type { RedactDetails } from '../hooks/useRedactDetails.ts';

/**
 * PDK-204: the copy is saved, and a covered or deleted word is also in plain sight on a page. Says where, and offers
 * to hide it there the way the person hid it, which saves the file again.
 */
export default function RepeatsNote({ repeats, busy, onHide }: { repeats: NonNullable<RedactDetails['repeats']>; busy: boolean; onHide(): void }) {
  const t = useRedactMessages();
  const { found, hide } = repeats;
  const several = found.length > 1;
  const label = {
    cover: several ? t.repeats.coverAll : t.repeats.cover,
    remove: several ? t.repeats.removeAll : t.repeats.remove,
  };
  return (
    <div class={styles.repeats} role="status" data-redact-repeats>
      {repeatLines(found, t).map((line) => <p key={line} class={styles.line}>{line}</p>)}
      {hide && <button type="button" class={styles.hide} disabled={busy} onClick={onHide} data-redact-repeats-hide>{label[hide]}</button>}
    </div>
  );
}
