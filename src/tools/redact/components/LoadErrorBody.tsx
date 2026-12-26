import { hrefInPageLanguage } from '#lib/handoff/pageLanguage.ts';
import { FileActions } from '#shell/ToolShell.tsx';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';

/**
 * RED-39: a failed load used to leave no way out on a phone - the file is already set, so no dropzone shows, and
 * Replace lives in the toolbar that never mounted. It renders inside BasePdfTool, so the shell's own Replace
 * (FileActions, through useToolShell().requestReplace) is in reach.
 */
export default function LoadErrorBody({ keptLine }: { keptLine: string | null }) {
  const t = useRedactMessages();
  return (
    <>
      {t.loadErrorLead} <a href={hrefInPageLanguage('/unlock/')}>{t.loadErrorUnlock}</a> {t.loadErrorTail} {keptLine}
      <FileActions />
    </>
  );
}
