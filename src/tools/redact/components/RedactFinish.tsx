import type { ComponentChildren } from 'preact';
import EditorExportActions from '#editor-ui/EditorExportActions.tsx';
import styles from './RedactFinish.module.css';
import { useRedactEditorMessages, useRedactMessages } from '../state/redactMessagesContext.tsx';
import { DoneHandoffs, DoneResult } from './RedactDone.tsx';
import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';
import type { PictureType } from '../lib/pictureType.ts';
import { finishCountText, finishStatusText, isBusy, type FinishFacts } from '../lib/finishState.ts';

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
  /** The export error. */
  children?: ComponentChildren;
  /** The rating ask, rendered last. */
  rating?: ComponentChildren;
  /** PDK-179: the copy the check held back, shown where the actions were. */
  hold?: ComponentChildren;
  /** PDK-186: where the words still are, for a save pressed here (SaveNote), or null. */
  ask?: ComponentChildren;
  /** The bar of a running save, unless the toolbar shows it. */
  saving?: ComponentChildren;
}

export default function RedactFinish({
  facts, canShare, shareReady, onDownload, onPrepareShare, onShare, onHandoff, handoffBusy, handoffFailed, picture = null, children, rating, hold = null, ask = null, saving = null,
}: RedactFinishProps) {
  const [t, editorText] = [useRedactMessages(), useRedactEditorMessages()];
  const { phase } = facts;
  const words = picture ? t.picture : t;
  const saved = phase === 'saved';
  // PDK-179: making the copy and checking it are one wait; the hand-offs come back once it has left.
  const busy = isBusy(facts);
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
          {ask}
          {busy && saving}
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
