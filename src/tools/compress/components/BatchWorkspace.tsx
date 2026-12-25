import type { ComponentChildren } from 'preact';
import FileName from '#shell/FileName.tsx';
import PhoneHeadRow from '#shell/pageWorkspace/PhoneHeadRow.tsx';
import PhoneFinish from '#shell/pageWorkspace/PhoneFinish.tsx';
import { workspaceStyles } from '#shell/pageWorkspace/PageWorkspace.tsx';
import type { useDownloadFlow } from '#shell/pageWorkspace/useDownloadFlow.ts';
import ToolShell, { FileActions } from '#shell/ToolShell.tsx';
import layoutStyles from '#shell/loadedLayout.module.css';
import type { useComparePreviews } from '../hooks/useComparePreviews.ts';
import type { useImageBatch } from '../hooks/useImageBatch.ts';
import { useOpenedPhoto } from '../hooks/useOpenedPhoto.ts';
import { batchFileName } from '../lib/batchView.ts';
import { formatBytes } from '../lib/resultView.ts';
import type { CompressMessages } from '../messages';
import styles from '../PdfCompressTool.module.css';
import BatchGrid from './BatchGrid.tsx';
import gridStyles from './BatchGrid.module.css';
import BatchPreview from './BatchPreview.tsx';
import { TargetSizePanel, type OnTargetChange } from './LevelPicker.tsx';
import ResultSheet from './ResultSheet.tsx';

interface BatchWorkspaceProps {
  t: CompressMessages;
  batch: ReturnType<typeof useImageBatch>;
  /** The island's compare previews, free while a set is open: one photo's preview borrows them. */
  compare: ReturnType<typeof useComparePreviews>;
  flow: ReturnType<typeof useDownloadFlow>;
  /** What the pick left out, drawn with the class it is given. */
  notes: (className: string) => ComponentChildren;
  targetKB: number;
  /** The single photo's presets. */
  presets: number[];
  /** The field's own state; the batch's target trails it while a typed value settles. */
  onTargetKBChange: (kb: number) => void;
  arrow: string;
}

/** COMP-04: the loaded state for several photos, on the single photo's grid: strip, target, rows, Download. */
export default function BatchWorkspace({ t, batch, compare, flow, notes, targetKB, presets, onTargetKBChange, arrow }: BatchWorkspaceProps) {
  const { prepared } = batch;
  const { openedRow, returnTo, open, back } = useOpenedPhoto(batch.state.rows);
  const onTargetChange: OnTargetChange = (kb, options) => {
    onTargetKBChange(kb);
    batch.setTarget(kb, options);
  };
  const detail = prepared.parts ? formatBytes(prepared.parts.reduce((total, part) => total + part.blob.size, 0)) : undefined;
  const fileName = batchFileName(t.batchLabel, batch.summary.total, prepared.parts);
  return (
    <div class={layoutStyles['finish-frame']}>
      {/* The set's one output name is the zip's; it is not renameable. */}
      <PhoneHeadRow heading={<p class={workspaceStyles['doc-heading']}><FileName name={fileName} /></p>}>
        <PhoneFinish
          flow={flow}
          prepared={prepared}
          fileName={fileName}
          detail={detail ?? ''}
          handoffs={[]}
          labels={{ download: t.downloadShort, ready: t.readyAnnouncement, closeStrip: t.closeStrip, handoffFailed: t.handoffFailed }}
        />
      </PhoneHeadRow>
      <div data-fills-stage class={`${styles['loaded-layout']} ${styles['batch-layout']}`} data-compress-status={batch.phase} data-compress-batch>
        <div class={styles.strip} data-strip>
          <ToolShell flush>
            <FileActions />
          </ToolShell>
        </div>
        <BatchGrid
          t={t}
          rows={batch.state.rows}
          summary={batch.summary}
          targetKB={batch.state.targetKB}
          arrow={arrow}
          thumbnails={batch.thumbnails}
          focusOn={returnTo}
          hidden={!!openedRow}
          notes={notes(gridStyles.note)}
          onOpen={open}
        />
        {openedRow && (
          <BatchPreview
            t={t}
            compare={compare}
            row={openedRow}
            rows={batch.state.rows}
            targetKB={batch.state.targetKB}
            arrow={arrow}
            urlFor={batch.urlFor}
            onSaved={flow.onPartSaved}
            onOpen={open}
            onBack={back}
          />
        )}
        <div class={styles.controls} data-controls>
          <TargetSizePanel
            t={t}
            targetKB={targetKB}
            presets={presets}
            onChange={onTargetChange}
            inputId="image-target-size-input"
            min={5}
            step={5}
          />
        </div>
        <ResultSheet
          t={t}
          flow={flow}
          prepared={prepared}
          fileName={fileName}
          detail={detail}
          handoffTools={[]}
          shown
          presetKB={batch.state.targetKB}
          warmBuild={prepared.prepareNow}
          retry={batch.retry}
        />
      </div>
    </div>
  );
}
