import { useEffect, useRef, useState } from 'preact/hooks';
import { useReplay } from '#shell/verb/useReplay.ts';
import { markArrival, noteFileArrival } from '#lib/handoff/fileArrival.ts';
import { useLatestRun } from '#lib/hooks/useLatestRun.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { codeFailed } from '#lib/telemetry/failed.ts';
import styles from './PracticeLetter.module.css';

/** The letter a page offers to try the tool on, and its words (src/pages/redact.astro). */
export interface OfferedLetter {
  fileName: string;
  href: string;
  /** Its first page as a picture. */
  preview: string;
  /** What the picture is. */
  alt: string;
  /** What a press does. */
  action: string;
  failed: string;
}

const COVERED = [styles.name, styles.id, styles.nameField, styles.idField, styles.phoneField, styles.face];
const BLURRED = new Set([styles.name, styles.nameField, styles.face]);

/**
 * The empty sheet's picture: the practice letter with Redact's marks on it, and one button that opens that
 * letter in the tool. The PDF is asked for by the press, never by the visit.
 */
export default function PracticeLetter({ letter, ownPicks, onOpen }: {
  letter: OfferedLetter;
  /** How many times the person has given the tool a file of their own; one given after the press wins over the letter. */
  ownPicks: { readonly current: number };
  onOpen: (files: File[]) => void;
}) {
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  const stage = useRef<HTMLSpanElement>(null);
  const run = useLatestRun(() => [ownPicks.current]);
  useReplay(stage);
  // The sheet goes when a file opens; before that, while one is still being read, `ownPicks` has moved.
  useEffect(() => () => { run.invalidate(); }, []);

  const open = async () => {
    if (state === 'busy') return;
    const ticket = run.begin();
    setState('busy');
    let status: number | 'unknown' = 'unknown';
    try {
      const response = await fetch(letter.href);
      status = response.status;
      if (!response.ok) throw new Error('sample');
      const file = new File([await response.blob()], letter.fileName, { type: 'application/pdf' });
      setState('ready');
      if (!ticket.isCurrent()) return;
      markArrival('practice');
      onOpen(noteFileArrival([file], 'practice'));
    } catch (err) {
      setState('ready');
      if (!ticket.isCurrent()) return;
      reportError('pdf_tool_run', codeFailed('RedactLoadSample', err, { asset: 'sample', status }), 'load_sample');
      setState('failed');
    }
  };

  const press = () => {
    void open(); // reason: open() reports its own failure and never rejects
  };

  return (
    <>
      <button type="button" class={styles.band} onClick={press} aria-busy={state === 'busy'} data-practice-letter>
        <span class={styles.stage} ref={stage}>
          <span class={styles.paper}>
            <img src={letter.preview} alt={letter.alt} width="595" height="640" />
            {COVERED.map((place) => (
              <span key={place} class={`${styles.mark} ${place}`}>
                {BLURRED.has(place) && <img src={letter.preview} alt="" width="595" height="640" />}
              </span>
            ))}
          </span>
        </span>
        <span class={styles.action}>
          {letter.action}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7" /></svg>
        </span>
      </button>
      {state === 'failed' && <p class={styles.failed} role="alert">{letter.failed}</p>}
    </>
  );
}
