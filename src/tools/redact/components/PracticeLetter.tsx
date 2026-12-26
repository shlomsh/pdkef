import { useEffect, useState } from 'preact/hooks';
import { markArrival, noteFileArrival } from '#lib/handoff/fileArrival.ts';
import { useLatestRun } from '#lib/hooks/useLatestRun.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { codeFailed } from '#lib/telemetry/failed.ts';
import styles from './PracticeLetter.module.css';

/** The letter a page offers to try the tool on, and the words of the sheet that offers it (src/pages/redact.astro). */
export interface OfferedLetter {
  fileName: string;
  href: string;
  /** A simple drawing of it. */
  picture: string;
  /** What the picture is. */
  alt: string;
  /** What a press does. */
  action: string;
  failed: string;
  /** The sheet's heading, over the buttons. */
  drop: string;
  /** Under the caption while a file is over the page. */
  dropNote: string;
}

/** Beside Choose file: opens the practice letter in the tool. The PDF is asked for by the press, never by the visit. */
export default function PracticeLetter({ letter, ownPicks, onOpen }: {
  letter: OfferedLetter;
  /** How many times the person has given the tool a file of their own; one given after the press wins over the letter. */
  ownPicks: { readonly current: number };
  onOpen: (files: File[]) => void;
}) {
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  const run = useLatestRun(() => [ownPicks.current]);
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
      <button type="button" class={styles.action} onClick={press} aria-busy={state === 'busy'} data-practice-letter>
        {letter.action}
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7" /></svg>
      </button>
      {state === 'failed' && <p class={styles.failed} role="alert">{letter.failed}</p>}
    </>
  );
}
