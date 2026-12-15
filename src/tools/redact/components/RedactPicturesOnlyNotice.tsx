import ConfirmDialog from '#shell/ConfirmDialog.tsx';
import { useToolShell } from '#shell/ToolShell.tsx';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';

/**
 * Said once, when a PDF opens that pdf-lib cannot parse, before any work: it can only be saved as
 * pictures. Mounted inside BasePdfTool, so "Choose another file" is the shell's own Replace, which only
 * opens the picker: the current file's saved work is never touched. Escape, the close button and a click
 * outside count as Continue, never as choosing another file.
 */
export default function RedactPicturesOnlyNotice({ open, onContinue }: { open: boolean; onContinue: () => void }) {
  const t = useRedactMessages();
  const { requestReplace } = useToolShell();
  return (
    <ConfirmDialog
      open={open}
      titleId="redact-pictures-only-title"
      title={t.picturesOnlyTitle}
      confirmLabel={t.picturesOnlyContinue}
      cancelLabel={t.picturesOnlyChoose}
      tone="neutral"
      onConfirm={onContinue}
      onCancel={requestReplace}
      onDismiss={onContinue}
    >
      {t.picturesOnlyBody}
    </ConfirmDialog>
  );
}
