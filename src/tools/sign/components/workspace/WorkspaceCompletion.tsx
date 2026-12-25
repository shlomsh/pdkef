import { Eraser, Shrink } from 'lucide-preact';
import type { SignMessages } from '#editor/registry/messages.ts';
import EditorExportActions from '#editor-ui/EditorExportActions.tsx';
import ExportHandoffs from '#shell/ExportHandoffs.tsx';
import pdfToolStyles from '#shell/PdfTool.module.css';
import type { PdfWorkspaceProps } from '../pdfWorkspaceProps.ts';

const NOOP_HANDOFF = () => {};

interface WorkspaceCompletionProps {
  status: PdfWorkspaceProps['status'];
  output: PdfWorkspaceProps['output'];
  handoff: PdfWorkspaceProps['handoff'];
  exportBlocked: boolean;
  t: SignMessages;
}

/** Below the pages: the export buttons, then the next-tool row once a signed export exists. */
export default function WorkspaceCompletion({ status, output, handoff, exportBlocked, t }: WorkspaceCompletionProps) {
  const { save: handleSavePdf, download: handleDownloadPdf, share: handleSharePdf, canShare: canSharePdf = false, shareReady = false } = output;
  const { exportReady: handoffExport = false, busy: handoffBusy = false, failed: handoffFailed = false, onHandoff = NOOP_HANDOFF } = handoff ?? {};
  return (
    <>
      {/* Complete signing button */}
      <EditorExportActions
        variant="completion"
        canShare={canSharePdf}
        shareReady={shareReady}
        disabled={status === 'signing' || exportBlocked}
        onDownload={handleDownloadPdf}
        onPrepareShare={handleSavePdf}
        onShare={handleSharePdf}
        shareLabel={t.shareButton}
        downloadLabel={t.downloadButton}
        dir={t.dir}
        lang={t.lang}
        describedBy={exportBlocked ? 'sign-export-readiness' : undefined}
      />
      {handoffExport && (
        <>
          <ExportHandoffs
            items={[
              { tool: 'compress', label: t.compressItHandoff, Icon: Shrink },
              { tool: 'redact', label: t.redactItHandoff, Icon: Eraser },
            ]}
            busy={handoffBusy}
            onHandoff={onHandoff}
          />
          {handoffFailed && (
            <p className={`${pdfToolStyles['hint-message']} ${pdfToolStyles.danger}`} role="status">{t.handoffFailed}</p>
          )}
        </>
      )}
    </>
  );
}
