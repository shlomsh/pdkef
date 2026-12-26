import type { HighlightMessages } from '../messages.ts';
import { useHighlightMessages } from '../state/highlightMessagesContext.tsx';
import styles from './FullscreenChip.module.css';

/**
 * READ-29: the way into full screen, a Paper chip at the end of the editor card's file line (ToolShell's `aside`).
 * It replaced the pull cord, which read as a gimmick. Paper, not teal: a teal fill in the tool row means an armed tool,
 * and the row's one outlined control is Download. The four corners spread a little on hover and press.
 * `data-fullscreen-toggle` is the hook full screen returns keyboard focus to after a way out, and the e2e helper presses.
 */
export default function FullscreenChip({ onToggle, labels: given }: { onToggle(): void; labels?: HighlightMessages['fullscreen'] }) {
  const t = useHighlightMessages();
  const labels = given ?? t.fullscreen;
  return (
    <button type="button" class={styles.chip} onClick={onToggle} aria-label={labels.label} data-fullscreen-toggle>
      <svg class={styles.corners} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M8 3H5a2 2 0 0 0-2 2v3" />
        <path d="M16 3h3a2 2 0 0 1 2 2v3" />
        <path d="M21 16v3a2 2 0 0 1-2 2h-3" />
        <path d="M3 16v3a2 2 0 0 0 2 2h3" />
      </svg>
      <span class={styles.long} aria-hidden="true">{labels.label}</span>
      <span class={styles.short} aria-hidden="true">{labels.short}</span>
    </button>
  );
}
