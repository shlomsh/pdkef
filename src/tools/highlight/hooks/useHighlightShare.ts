import { useEffect, useRef, useState } from 'preact/hooks';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import type { usePdfShare } from '#lib/output/usePdfShare.js';
import type { HighlightMessages } from '../messages.ts';
import { useHighlightMessages } from '../state/highlightMessagesContext.tsx';

type SharePdf = Pick<ReturnType<typeof usePdfShare>, 'canSharePdf' | 'shareReady' | 'clearPrepared' | 'sharePrepared'>;
type ShareResult = { status: string; error?: unknown };
/** Where a share stands. `tap`: the file took longer than the browser lets one tap last, so the sheet waits for another. */
export type SharePhase = 'idle' | 'building' | 'open' | 'tap' | 'failed';

/** What a finished share attempt says, and whether it counts as a share. `keepForTap` is the automatic attempt's error. */
function announceResult(result: ShareResult, t: HighlightMessages, setAnnouncement: (message: string) => void, keepForTap: boolean) {
  if (result.status === 'shared') {
    setAnnouncement(t.shared);
    recordAction('share');
  } else if (result.status === 'canceled') {
    setAnnouncement(t.shareCanceled);
  } else if (result.status === 'error') {
    if (keepForTap) {
      setAnnouncement(t.shareReady);
    } else {
      console.error(result.error);
      setAnnouncement(t.shareError);
    }
  }
}

/**
 * Share for Highlight, as Redact has it: the first tap builds the file, and where the browser still counts the tap
 * the sheet opens at once; otherwise the file stays prepared and the next tap opens it. A prepared file is dropped
 * whenever `resetKey` changes (the file, its revision or its name), and so is one still being built, so a stale one is
 * never shared.
 */
export function useHighlightShare({ share, prepareFile, resetKey, setAnnouncement }: {
  share: SharePdf;
  prepareFile: () => Promise<boolean>;
  resetKey: unknown;
  setAnnouncement: (message: string) => void;
}) {
  const t = useHighlightMessages();
  const { shareReady, sharePrepared, clearPrepared } = share;
  const building = useRef(false);
  const wantsSheet = useRef(false);
  /** The build under way is of a document that has changed since. */
  const outdated = useRef(false);
  const latestPrepare = useRef(prepareFile);
  latestPrepare.current = prepareFile;
  const [phase, setPhase] = useState<SharePhase>('idle');
  const openSheet = async (automatic: boolean) => {
    setPhase('open');
    const result = await sharePrepared();
    if (result.status === 'unavailable') return; // a second tap while the sheet is open; the first one answers
    setPhase(result.status !== 'error' ? 'idle' : automatic ? 'tap' : 'failed');
    announceResult(result, t, setAnnouncement, automatic);
  };

  useEffect(() => {
    clearPrepared();
    wantsSheet.current = false;
    outdated.current = building.current;
    setPhase('idle');
  }, [resetKey]); // eslint-disable-line react-hooks/exhaustive-deps -- clearPrepared is stable; the key is the trigger

  useEffect(() => {
    if (!shareReady || !wantsSheet.current || outdated.current) return;
    wantsSheet.current = false;
    void openSheet(true); // reason: sharePrepared returns its failures in the result
  }, [shareReady]); // eslint-disable-line react-hooks/exhaustive-deps -- runs once per prepared file, inside the tap's activation window

  const onPrepareShare = async () => {
    if (building.current && !outdated.current) return;
    wantsSheet.current = true;
    setPhase('building');
    setAnnouncement(t.sharePreparing);
    if (building.current) return; // the loop below makes the new file once the outdated one is out of the way
    building.current = true;
    try {
      let made = await latestPrepare.current();
      while (outdated.current) {
        clearPrepared();
        outdated.current = false;
        if (!wantsSheet.current) return;
        made = await latestPrepare.current();
      }
      if (!made) {
        wantsSheet.current = false;
        setPhase('failed');
        setAnnouncement(t.shareError);
      }
    } finally {
      building.current = false;
    }
  };

  const onShare = () => openSheet(false);

  return { canShare: share.canSharePdf, shareReady, phase, onPrepareShare, onShare };
}
