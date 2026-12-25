import { useEffect, useId, useRef } from 'preact/hooks';
import type { ShellMessages } from './shellMessages.ts';
import styles from './DraftRetentionHint.module.css';

/** What the info icon beside the draft line says: how long work is kept, or why it is not being saved and what to do (PDK-195, PDK-163). */
export const draftHintOf = (state: string | undefined, messages: ShellMessages): string | null =>
  state === 'newer' ? messages.draftNewerInfo : state === 'error' ? messages.draftNotSavedInfo : state === 'conflict' ? null : messages.draftRetentionInfo;

/** A quiet info affordance next to the "Draft saved" chip: what pdkef's
 * on-device draft cache actually promises (28 days, 6 files), stated once
 * rather than left to the FAQ. Static copy, not personalized to this draft.
 * `align="end"` opens the bubble upward and back over the row, for an icon at
 * the end of a row in a scrolling region (Merge's rail), where a centred,
 * downward bubble would be cut off. */
export default function DraftRetentionHint({ label, align = 'center' }: { label: string; align?: 'center' | 'end' }) {
  const tipId = useId();
  // On touch the bubble shows while the icon has focus, and a press that cancels its touchstart
  // (a placed box, Peek) leaves focus where it is, so the next press outside takes it away here.
  const listening = useRef<AbortController | null>(null);
  const stopListening = () => listening.current?.abort();
  useEffect(() => stopListening, []);
  const closeOnPressOutside = ({ currentTarget: icon }: { currentTarget: HTMLSpanElement }) => {
    listening.current = new AbortController();
    document.addEventListener('pointerdown', (press) => {
      if (!icon.contains(press.target as Node)) icon.blur();
    }, { capture: true, signal: listening.current.signal });
  };
  return (
    <span class={styles['info-icon']} data-align={align} tabIndex={0} aria-describedby={tipId} onFocus={closeOnPressOutside} onBlur={stopListening}>
      <span class={styles['info-hit']}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9.25" stroke="currentColor" stroke-width="1.6" />
          <path d="M12 11v5.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
          <circle cx="12" cy="7.75" r="1.05" fill="currentColor" />
        </svg>
      </span>
      <span class={styles['tooltip-bubble']} role="tooltip" id={tipId}>{label}</span>
    </span>
  );
}
