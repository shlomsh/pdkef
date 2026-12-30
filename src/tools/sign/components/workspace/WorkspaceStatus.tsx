import type { SignMessages } from '#editor/registry/messages.ts';
import ErrorMessage from '#shell/ErrorMessage.tsx';
import pdfToolStyles from '#shell/PdfTool.module.css';
import { FileActions } from '#shell/ToolShell.tsx';
import type { OpeningLines, PdfWorkspaceProps } from '../pdfWorkspaceProps.ts';
import styles from './WorkspaceStatus.module.css';

/**
 * MEM-44: when the engine could not load offline the card is that one line; otherwise the usual lead-in. A failed open
 * has no toolbar, so the card carries Replace itself (PDK-144). A failed export leaves the pages up, so its card is pinned.
 */
function ErrorCard({ t, errorDetail, opening }: { t: SignMessages; errorDetail: string | null; opening: OpeningLines | null }) {
  if (!opening) return <div className={styles.pinned}><ErrorMessage title={t.signingStoppedLabel} fullWidth job>{errorDetail}</ErrorMessage></div>;
  if (errorDetail) return <ErrorMessage title={t.signingStoppedLabel} fullWidth>{errorDetail}<FileActions /></ErrorMessage>;
  return (
    <ErrorMessage title={opening.failureLine ? '' : t.pdfDidntOpenTitle} fullWidth>
      {opening.failureLine ?? t.pdfDidntOpenBody} {opening.keptLine}
      <FileActions />
    </ErrorMessage>
  );
}

interface WorkspaceStatusProps {
  status: PdfWorkspaceProps['status'];
  errorDetail: string | null;
  opening: OpeningLines;
  t: SignMessages;
}

/** Under the editor: the progress line while signing, and the error card. */
export default function WorkspaceStatus({ status, errorDetail, opening, t }: WorkspaceStatusProps) {
  return (
    <>
      {/* Signing state */}
      {status === 'signing' && (
        <div className={pdfToolStyles['status-block--compact']}>
          <span className={`${pdfToolStyles['tool-primary-action-progress']} ${pdfToolStyles['tool-primary-action-progress--standalone']}`}>
            <svg className={pdfToolStyles['progress-ring']} width="22" height="22" viewBox="0 0 40 40">
              <circle className={pdfToolStyles['progress-ring-track']} cx="20" cy="20" r="18" stroke="var(--color-border-strong)" />
            </svg>
            {t.savingDocumentLayers}
          </span>
        </div>
      )}

      {/* Error Message */}
      {(status === 'error' || errorDetail) && <ErrorCard t={t} errorDetail={errorDetail} opening={status === 'error' ? opening : null} />}
    </>
  );
}
