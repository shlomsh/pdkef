import { useId } from 'preact/hooks';
import styles from './DraftRetentionHint.module.css';

/** Whether the draft line is about work that is being kept: not while saving fails, or is refused (PDK-195). */
export const showsRetention = (state: string | undefined) => state !== 'error' && state !== 'conflict' && state !== 'newer';

/** A quiet info affordance next to the "Draft saved" chip: what pdkef's
 * on-device draft cache actually promises (28 days, 6 files), stated once
 * rather than left to the FAQ. Static copy, not personalized to this draft.
 * `align="end"` opens the bubble upward and back over the row, for an icon at
 * the end of a row in a scrolling region (Merge's rail), where a centred,
 * downward bubble would be cut off. */
export default function DraftRetentionHint({ label, align = 'center' }: { label: string; align?: 'center' | 'end' }) {
  const tipId = useId();
  return (
    <span class={styles['info-icon']} data-align={align} tabIndex={0} aria-describedby={tipId}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9.25" stroke="currentColor" stroke-width="1.6" />
        <path d="M12 11v5.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        <circle cx="12" cy="7.75" r="1.05" fill="currentColor" />
      </svg>
      <span class={styles['tooltip-bubble']} role="tooltip" id={tipId}>{label}</span>
    </span>
  );
}
