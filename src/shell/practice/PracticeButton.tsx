import { useEffect, useState } from 'preact/hooks';
import { lastWayIn, markArrival, noteFileArrival } from '#lib/handoff/fileArrival.ts';
import { useLatestRun } from '#lib/hooks/useLatestRun.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { codeFailed } from '#lib/telemetry/failed.ts';
import styles from './PracticeButton.module.css';

/** What a page offers to try its tool on, and the words of the sheet that offers it (src/site-lib/practiceOffers.ts). */
export interface PracticeOffer {
  files: { fileName: string; href: string; type: string }[];
  /** What a press does. */
  action: string;
  /** The same in Redact's `device` first screen, where it is a link under Choose file (deviceFirstScreen.css shows one of the two). */
  shortAction?: string;
  failed: string;
  /** The sheet's heading, over the buttons. */
  drop: string;
  /** Under the caption while a file is over the page. */
  dropNote: string;
}

/** Beside Choose file: opens the practice files in the tool. They are asked for by the press, never by the visit. */
export default function PracticeButton({ offer, onOpen }: {
  offer: PracticeOffer;
  onOpen: (files: File[]) => void;
}) {
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  const run = useLatestRun(() => [lastWayIn()]);
  // A file of the person's own given after the press wins: the sheet goes when it opens, and before that, while it
  // is still being read, `lastWayIn` has moved.
  useEffect(() => () => { run.invalidate(); }, []);

  const open = async () => {
    if (state === 'busy') return;
    const ticket = run.begin();
    setState('busy');
    let status: number | 'unknown' = 'unknown';
    try {
      const files = await Promise.all(offer.files.map(async ({ href, fileName, type }) => {
        const response = await fetch(href);
        if (!response.ok) {
          status = response.status;
          throw new Error('sample');
        }
        return new File([await response.blob()], fileName, { type });
      }));
      setState('ready');
      if (!ticket.isCurrent()) return;
      markArrival('practice');
      onOpen(noteFileArrival(files, 'practice'));
    } catch (err) {
      setState('ready');
      if (!ticket.isCurrent()) return;
      reportError('pdf_tool_run', codeFailed('ToolLoadSample', err, { asset: 'sample', status }), 'load_sample');
      setState('failed');
    }
  };

  const press = () => {
    void open(); // reason: open() reports its own failure and never rejects
  };

  return (
    <>
      <button type="button" class={styles.action} onClick={press} aria-busy={state === 'busy'} data-practice-open>
        {offer.shortAction ? <><span data-words="letter">{offer.action}</span><span data-words="device">{offer.shortAction}</span></> : offer.action}
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7" /></svg>
      </button>
      {state === 'failed' && <p class={styles.failed} role="alert">{offer.failed}</p>}
    </>
  );
}
