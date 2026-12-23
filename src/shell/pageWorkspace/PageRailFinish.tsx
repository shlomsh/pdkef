import type { ComponentProps } from 'preact';
import type { PreparedOutput } from '#lib/output/usePreparedOutput.ts';
import DownloadElement from '../DownloadElement.tsx';
import pdfToolStyles from '../PdfTool.module.css';
import FinishRow from './FinishRow.tsx';
import ReplaceFileLine from './ReplaceFileLine.tsx';
import type { HandoffTool, useDownloadFlow } from './useDownloadFlow.ts';

interface PageRailFinishProps {
  flow: ReturnType<typeof useDownloadFlow>;
  prepared: Pick<PreparedOutput, 'status' | 'url' | 'progress' | 'prepareNow'>;
  fileName: string;
  /** The result line under the label: "N pages · size". */
  detail: string;
  renderedCount: number;
  totalCount: number;
  pageCount: number;
  messages: ComponentProps<typeof DownloadElement>['messages'] & { buildFailed: string; shareLabel: string };
  isOutputNameBeingRenamed?: boolean;
  /** Compress and Sign, and the line for a hand-off that failed. Absent: Share alone. */
  handoffs?: { compress: string; sign: string; failed: string; tools?: HandoffTool[] };
}

/** The end of a page tool's rail: Download, Share and the hand-offs, then Replace file. */
export default function PageRailFinish({
  flow, prepared, fileName, detail, renderedCount, totalCount, pageCount, messages, isOutputNameBeingRenamed, handoffs,
}: PageRailFinishProps) {
  const ready = prepared.status === 'ready';
  return (
    <>
      <DownloadElement
        state={flow.downloadState}
        href={ready ? prepared.url : null}
        fileName={fileName}
        detail={detail}
        renderedCount={renderedCount}
        totalCount={totalCount}
        pageCount={pageCount}
        progress={prepared.progress}
        errorMessage={messages.buildFailed}
        messages={messages}
        onPreparingTap={flow.onRowPreparingTap}
        onWarm={prepared.prepareNow}
        onDownloadClick={flow.onDownloadTap}
        isOutputNameBeingRenamed={isOutputNameBeingRenamed}
      />

      <FinishRow
        ready={ready}
        shareReady={flow.shareReady}
        onShare={flow.handleShare}
        busy={flow.handoffBusy}
        onHandoff={handoffs && ((tool) => { void flow.requestHandoff(tool); /* reason: requestHandoff catches its own failure and shows the hand-off error */ })}
        onWarm={prepared.prepareNow}
        labels={{ share: messages.shareLabel, compress: handoffs?.compress, sign: handoffs?.sign }}
        tools={handoffs?.tools}
      />

      {handoffs && flow.handoffFailed && (
        <p class={`${pdfToolStyles['hint-message']} ${pdfToolStyles.danger}`} role="status">{handoffs.failed}</p>
      )}

      {/* Starting over with another file ends the rail, at every width (UX guideline 20). */}
      <ReplaceFileLine />
    </>
  );
}
