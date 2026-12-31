import { useId, useRef } from 'preact/hooks';
import type { HeavyVerdict } from '../lib/heavy/heavyFile.ts';
import { useHighlightMessages } from '../state/highlightMessagesContext.tsx';
// One card look for both offers over page 1.
import styles from './ScanOffer.module.css';

interface Props {
  verdict: HeavyVerdict;
  pages: number;
  busy: boolean;
  failed: false | 'error' | 'unavailable';
  onAccept: (tool: HeavyVerdict) => void;
  onKeepAsIs: () => void;
}

/** A thick stack of sheets, which settles as the card arrives. */
const Stack = () => (
  <svg class={styles.sheet} viewBox="0 0 32 40" width="32" height="40" aria-hidden="true">
    <rect x="3" y="2" width="22" height="30" rx="3" fill="none" stroke="currentColor" stroke-width="2" />
    <path d="M29 8v26a3 3 0 0 1-3 3H8M9 11h10M9 18h10M9 25h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
  </svg>
);

/** The card over page 1 for a file that is heavy for this device: what would make it lighter, and the choice. */
export default function HeavyFileOffer({ verdict, pages, busy, failed, onAccept, onKeepAsIs }: Props) {
  const t = useHighlightMessages();
  const o = t.heavyOffer;
  const titleId = useId();
  const pressed = useRef<HeavyVerdict>(verdict);
  const tools: HeavyVerdict[] = verdict === 'split' ? ['split'] : pages > 1 ? ['compress', 'split'] : ['compress'];
  const detail = verdict === 'compress' && pages <= 1 ? o.compress.onePageDetail : o[verdict].detail;
  const accept = (tool: HeavyVerdict) => { pressed.current = tool; onAccept(tool); };
  return (
    <div class={styles.card} role="group" aria-labelledby={titleId} data-heavy-offer>
      <div class={styles.body}>
        <Stack />
        <div>
          <p class={styles.title} id={titleId}>{o[verdict].title}</p>
          <p class={styles.detail}>{failed === 'unavailable' ? o.unavailable[pressed.current] : failed ? t.scanOffer.failed : detail}</p>
        </div>
      </div>
      <div class={`${styles.actions} ${styles.wrap}`}>
        {tools.map((tool, i) => (
          <button key={tool} type="button" class={i === 0 ? styles.straighten : styles.second} aria-disabled={busy} onClick={() => accept(tool)}>{o[tool].button}</button>
        ))}
        <button type="button" class={styles.keep} onClick={onKeepAsIs}>{t.scanOffer.keepAsIs}</button>
      </div>
    </div>
  );
}
