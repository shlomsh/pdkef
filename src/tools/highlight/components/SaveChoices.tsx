import { useEffect, useRef } from 'preact/hooks';
import type { useHighlightShare, SharePhase } from '../hooks/useHighlightShare.ts';
import type { PrintNotes } from '../lib/print/printMenu.ts';
import type { HighlightMessages } from '../messages.ts';
import { useHighlightMessages } from '../state/highlightMessagesContext.tsx';
import { PrintMenuList } from './PrintMenu.tsx';
import controls from '#editor-ui/EditorControls.module.css';
import printStyles from './PrintMenu.module.css';
import styles from './SaveChoices.module.css';

type ShareProps = ReturnType<typeof useHighlightShare>;

const shareStatus = (phase: SharePhase, t: HighlightMessages) => ({ idle: null, open: null, building: t.sharePreparing, tap: t.shareReady, failed: t.shareError })[phase];

/**
 * Share as a menu item. The menu stays open until the sheet is done with: a slow file needs a second tap, and a menu that
 * had closed would leave nothing to say so.
 */
function ShareItem({ share, close }: { share: ShareProps; close(): void }) {
  const t = useHighlightMessages();
  const { phase } = share;
  const last = useRef(phase);
  useEffect(() => {
    if (last.current === 'open' && phase === 'idle') close();
    last.current = phase;
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps -- the phase is the trigger
  const status = shareStatus(phase, t);
  return (
    <button
      type="button" role="menuitem" class={`${controls['menu-item']} ${printStyles.item} ${styles.share}`} aria-busy={phase === 'building' || undefined}
      onClick={() => void (share.shareReady ? share.onShare() : share.onPrepareShare())}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 10.5l6.8-4M8.6 13.5l6.8 4" />
      </svg>
      <span class={controls['menu-item-text']}>
        <span>{t.capsule.share}</span>
        {status && <span class={controls['menu-item-desc']} data-share-status>{status}</span>}
      </span>
    </button>
  );
}

/** Under 920 px the row has no room for Share and Print, so Download's arrow holds them: Share, then the ways to print. */
export default function SaveChoices({ share, withComments, onPrint, close }: {
  share?: ShareProps;
  withComments: boolean;
  onPrint(notes: PrintNotes): void;
  close(): void;
}) {
  const t = useHighlightMessages();
  return (
    <>
      {share?.canShare && <ShareItem share={share} close={close} />}
      {share?.canShare && <div class={styles.line} role="separator" />}
      <div role="group" aria-label={t.capsule.print}>
        <div class={styles.heading} aria-hidden="true">{t.capsule.print}</div>
        <PrintMenuList withComments={withComments} onChoose={(notes) => { close(); onPrint(notes); }} />
      </div>
    </>
  );
}
