import { useEffect, useRef, useState } from 'preact/hooks';
import styles from '../PdfCompressTool.module.css';
import pdfToolStyles from '#shell/PdfTool.module.css';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { isolateLtr } from '#lib/text/format.js';
import { presetLinkFor } from '../lib/presetLink.ts';
import type { CompressMessages } from '../messages';

const DONE_MS = 2500;

interface CopyPresetLinkProps {
  t: CompressMessages;
  /** The exact size this result was made at. */
  kb: number;
}

/** SEO-68: one quiet control after an exact-size result that copies a link to this page set to that size. */
export default function CopyPresetLink({ t, kb }: CopyPresetLinkProps) {
  const [phase, setPhase] = useState<'idle' | 'done' | 'manual'>('idle');
  const link = presetLinkFor(location.origin, location.pathname, kb);
  // The number and its unit are one left-to-right run, so a right-to-left sentence keeps "200 KB" in that order.
  const size = isolateLtr(`${kb} KB`, t.dir);
  const field = useRef<HTMLInputElement>(null);

  // The button that was pressed is gone once the field replaces it, so focus moves to the field with the link selected.
  useEffect(() => {
    if (phase === 'manual') field.current?.focus();
  }, [phase]);

  useEffect(() => {
    if (phase !== 'done') return;
    const id = setTimeout(() => setPhase('idle'), DONE_MS);
    return () => clearTimeout(id);
  }, [phase]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setPhase('done');
    } catch {
      // expected: no clipboard API, or the browser refused it; the link is shown to copy by hand
      setPhase('manual');
    }
  };

  if (phase === 'manual') {
    return (
      <label class={styles['preset-link']}>
        {t.copyPresetLinkManual}
        <input ref={field} type="text" readOnly value={link} dir="ltr" onFocus={(e) => (e.currentTarget as HTMLInputElement).select()} />
      </label>
    );
  }
  const done = phase === 'done' ? formatMessage(t.copyPresetLinkDone, { size }) : '';
  // The button stays in place while it says the link was copied, so keyboard focus is not dropped to the page;
  // the live region beside it is always there, so a screen reader hears the confirmation.
  return (
    <>
      <button type="button" class={`${pdfToolStyles['quiet-link']} ${styles['preset-link']}`} onClick={() => { void copy(); /* reason: copy catches its own refusal and shows the link instead */ }}>
        {done || formatMessage(t.copyPresetLink, { size })}
      </button>
      <span class="sr-only" role="status">{done}</span>
    </>
  );
}
