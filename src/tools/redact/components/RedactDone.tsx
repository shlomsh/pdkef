import { FileInput, FileSignature, Shrink, type LucideIcon } from 'lucide-preact';
import ExportHandoffs from '#shell/ExportHandoffs.tsx';
import OpeningLogo from '#shell/OpeningLogo.tsx';
import { formatFileSize } from '#lib/text/format.js';
import pdfToolStyles from '#shell/PdfTool.module.css';
import styles from './RedactDone.module.css';
import type { RedactMessages } from '../messages.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';
import type { PictureType } from '../lib/pictureType.ts';
import { finishAttachmentText, finishCleanedText, finishLookText, finishStatusText, finishUnreadText, handoffLabels, type FinishFacts } from '../lib/finishState.ts';
import { finishHandoffs } from '../lib/finishHandoffs.ts';

/** Each target's words and icon: the icon is the one the target tool carries in `src/data/tools.js` (`redactHandoffIcons.test.tsx`). */
const handoffFace = (t: RedactMessages) => ({
  compress: { label: handoffLabels(t).compress, Icon: Shrink },
  sign: { label: handoffLabels(t).sign, Icon: FileSignature },
  'image-to-pdf': { label: handoffLabels(t)['image-to-pdf'], Icon: FileInput },
} satisfies Record<RedactHandoffTarget, { label: string; Icon: LucideIcon }>);

/** What to know about the saved copy: any file detail that went with the words, and to look it over. */
function DoneNotes({ facts }: { facts: FinishFacts }) {
  const t = useRedactMessages();
  const cleaned = finishCleanedText(facts, t);
  const look = finishLookText(facts, t);
  const unread = finishUnreadText(facts, t);
  const attached = finishAttachmentText(facts, t);
  return (
    <>
      {cleaned && <p class={styles.line} data-redact-cleaned>{cleaned}</p>}
      {attached && <p class={styles.line} data-redact-attached-file>{attached}</p>}
      {unread && <p class={styles.line} data-redact-unread>{unread}</p>}
      {look && <p class={styles.line} data-redact-look={facts.unchecked ?? 'over'}>{look}</p>}
    </>
  );
}

/** The saved result, in the pinned strip and in the row under the pages. */
export function DoneResult({ facts, live = true }: { facts: FinishFacts; live?: boolean }) {
  const t = useRedactMessages();
  if (facts.phase !== 'saved') return null;
  return (
    <div class={styles.result} data-redact-done-result>
      <p class={styles.line} role={live ? 'status' : undefined}>{finishStatusText(facts, t)}</p>
      <DoneNotes facts={facts} />
    </div>
  );
}

/** PDK-186: the same over the question that follows a download, which covers the strip: saved, look it over, how did we do. */
export function SavedLead({ facts }: { facts: FinishFacts }) {
  const t = useRedactMessages();
  return (
    <div class={styles.result}>
      <p class={styles.saved}><OpeningLogo size={40} />{t.finish.savedToDevice}</p>
      <DoneNotes facts={facts} />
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
