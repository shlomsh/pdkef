import type { ComponentChildren } from 'preact';
import { useToolShell } from '../ToolShell.tsx';
import { englishShellMessages } from '../shellMessages.ts';
import pdfToolStyles from '../PdfTool.module.css';
import { workspaceStyles } from './PageWorkspace.tsx';
import type { OpenPageDocument } from './useOpenPageDocument.ts';

interface PageLoadStatusProps {
  status: OpenPageDocument['loadStatus'];
  loadingText: string;
  /** The tool's own words for a file that did not open. */
  failure: ComponentChildren;
}

/** A page tool's file while it is being read, and when it did not open: the failure, then Replace. */
export default function PageLoadStatus({ status, loadingText, failure }: PageLoadStatusProps) {
  const { requestReplace, messages = englishShellMessages } = useToolShell();
  if (status === 'loading-file') {
    return (
      <div class={pdfToolStyles['status-block']}>
        <p class={pdfToolStyles['status-text-muted']}>{loadingText}</p>
      </div>
    );
  }
  if (status !== 'error') return null;
  return (
    <>
      {failure}
      <div class={workspaceStyles['quiet-row']}>
        <button type="button" class={workspaceStyles['quiet-button']} onClick={requestReplace} title={messages.replaceTitle}>{messages.replaceLabel}</button>
      </div>
    </>
  );
}
