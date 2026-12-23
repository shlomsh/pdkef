import type { ComponentChildren } from 'preact';
import { FileInput, FileSignature, Shrink, type LucideIcon } from 'lucide-preact';
import ExportHandoffs from '#shell/ExportHandoffs.tsx';
import { formatFileSize } from '#lib/text/format.js';
import pdfToolStyles from '#shell/PdfTool.module.css';
import styles from './RedactDone.module.css';
import type { RedactMessages } from '../messages.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';
import type { PictureType } from '../lib/pictureType.ts';
import { finishCleanedText, finishPagesText, finishStatusText, type FinishFacts } from '../lib/finishState.ts';
import { finishHandoffs } from '../lib/finishHandoffs.ts';

/** Each target's words and icon: the icon is the one the target tool carries in `src/data/tools.js` (`redactHandoffIcons.test.tsx`). */
const handoffFace = (t: RedactMessages) => ({
  compress: { label: t.compressIt, Icon: Shrink },
  sign: { label: t.signIt, Icon: FileSignature },
  'image-to-pdf': { label: t.makeItPdf, Icon: FileInput },
} satisfies Record<RedactHandoffTarget, { label: string; Icon: LucideIcon }>);

/**
 * The saved result: what was saved, then the one line about pictures. Shared by the pinned strip and the bottom row.
 * The strip puts what the check found between the two (PDK-185), and its own class on the second.
 */
export function DoneResult({ facts, live = true, pagesClass, children }: { facts: FinishFacts; live?: boolean; pagesClass?: string; children?: ComponentChildren }) {
  const t = useRedactMessages();
  if (facts.phase !== 'saved') return null;
  const status = finishStatusText(facts, t);
  const cleaned = finishCleanedText(facts, t);
  const pages = finishPagesText(facts, t);
  return (
    <div class={styles.result} data-redact-done-result>
      {status && <p class={styles.line} role={live ? 'status' : undefined}>{status}</p>}
      {cleaned && <p class={styles.line} data-redact-cleaned>{cleaned}</p>}
      {children}
      {pages && <p class={pagesClass ? `${styles.line} ${pagesClass}` : styles.line}>{pages}</p>}
    </div>
  );
}

export interface DoneHandoffsProps {
  fileSize: number | null;
  busy: boolean;
  failed: boolean;
  onHandoff(tool: RedactHandoffTarget): void;
  /** RED-77: set when a picture was opened; the list is `finishHandoffs`' for that kind (RED-79). */
  picture?: PictureType | null;
}

/** The next tools for what was saved (Compress carries the size), plus the failure line. */
export function DoneHandoffs({ fileSize, busy, failed, onHandoff, picture = null }: DoneHandoffsProps) {
  const t = useRedactMessages();
  const face = handoffFace(t);
  const size = typeof fileSize === 'number' ? { detail: formatFileSize(fileSize) } : {};
  const items = finishHandoffs(picture !== null).map((tool) => ({ tool, ...face[tool], ...(tool === 'compress' ? size : {}) }));
  return (
    <>
      <ExportHandoffs
        items={items}
        busy={busy}
        onHandoff={(tool) => onHandoff(tool as RedactHandoffTarget)}
      />
      {failed && (
        <p class={`${pdfToolStyles['hint-message']} ${pdfToolStyles.danger}`} role="status">
          {t.handoffFailed}
        </p>
      )}
    </>
  );
}
