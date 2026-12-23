import type { ComponentChildren } from 'preact';
import EditorExportActions from '#editor-ui/EditorExportActions.tsx';
import pdfToolStyles from '#shell/PdfTool.module.css';
import styles from './RedactFinish.module.css';
import noteStyles from './RepeatsNote.module.css';
import { placesLeftText } from '../lib/placesNote.ts';
import type { PlacesLeft } from '../hooks/usePlacesLeft.ts';
import { useRedactEditorMessages, useRedactMessages } from '../state/redactMessagesContext.tsx';
import { DoneHandoffs, DoneResult } from './RedactDone.tsx';
import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';
import type { PictureType } from '../lib/pictureType.ts';
import { finishCountText, finishStatusText, type FinishFacts } from '../lib/finishState.ts';

export interface RedactFinishProps {
  facts: FinishFacts;
  canShare: boolean;
  shareReady: boolean;
  onDownload(): void;
  onPrepareShare(): void;
  onShare(): void;
  onHandoff(tool: RedactHandoffTarget): void;
  handoffBusy: boolean;
  handoffFailed: boolean;
  /** RED-77: the picture opened (exp.picture), or null for a PDF. */
  picture?: PictureType | null;
  /** The saved-file check slot, rendered last. */
  children?: ComponentChildren;
  /** The rating ask, rendered after the check. */
  rating?: ComponentChildren;
  /** PDK-179: the copy the check held back, shown where the actions were. */
  hold?: ComponentChildren;
  /** PDK-186: places with the same words still undecided, or null. */
  left?: PlacesLeft | null;
}

export default function RedactFinish({
  facts, canShare, shareReady, onDownload, onPrepareShare, onShare, onHandoff, handoffBusy, handoffFailed, picture = null, children, rating, hold = null, left = null,
}: RedactFinishProps) {
  const [t, editorText] = [useRedactMessages(), useRedactEditorMessages()];
  const { phase } = facts;
  const words = picture ? t.picture : t;
  const saved = phase === 'saved';
  // PDK-179: making the copy and checking it are one wait; the hand-offs come back once it has left.
  const busy = phase === 'exporting' || phase === 'checking';
  const status = finishStatusText(facts, t);
  const count = saved ? null : finishCountText(facts, t);

  const actions = (
    <div class={styles['action-row']}>
      <EditorExportActions
        variant="completion"
        lang={editorText.lang} dir={editorText.dir}
        canShare={canShare}
        shareReady={shareReady}
        disabled={busy}
        onDownload={onDownload}
        onPrepareShare={onPrepareShare}
        onShare={onShare}
        downloadTitle={words.downloadTitle} downloadLabel={editorText.downloadButton} shareLabel={editorText.shareButton}
        shareTitle={shareReady ? words.shareTitleReady : words.shareTitlePrepare}
      />
      {count && <p class={styles.caption} data-redact-count>{count}</p>}
    </div>
  );

  return (
    <div class={styles.finish}>
      {phase === 'empty' ? (
        <p class={styles.empty}>{words.emptyFinish}</p>
      ) : (
        <>
          {saved && <DoneResult facts={facts} />}
          {phase === 'held' && hold ? hold : actions}
          {left && (phase === 'ready' || phase === 'cancelled' || saved) && (
            <p class={styles.caption} data-redact-places-left>
              <span>{placesLeftText(left.count, t)}</span>{' '}
              <button type="button" class={noteStyles.quiet} onClick={left.show}>{t.places.showMe}</button>
            </p>
          )}
          {busy && (
            <span class={`${pdfToolStyles['tool-primary-action-progress']} ${pdfToolStyles['tool-primary-action-progress--standalone']}`}>
              <svg class={pdfToolStyles['progress-ring']} width="22" height="22" viewBox="0 0 40 40" aria-hidden="true">
                <circle class={pdfToolStyles['progress-ring-track']} cx="20" cy="20" r="18" stroke="var(--color-border-strong)" />
              </svg>
              {status}
            </span>
          )}
          {phase === 'cancelled' && status && <p class={styles.line} role="status">{status}</p>}
          {/* Everywhere Download is enabled: a tap makes the export first if none matches the document. */}
          {!busy && phase !== 'held' && (
            <DoneHandoffs fileSize={facts.fileSize} busy={handoffBusy} failed={handoffFailed} onHandoff={onHandoff} picture={picture} />
          )}
        </>
      )}
      {children}
      {rating}
    </div>
  );
}
