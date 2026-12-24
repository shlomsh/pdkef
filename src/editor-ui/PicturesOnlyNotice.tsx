import ConfirmDialog from '#shell/ConfirmDialog.tsx';
import { useToolShell } from '#shell/ToolShell.tsx';

interface PicturesOnlyNoticeProps {
  open: boolean;
  /** The dialog's label id; one notice shows at a time, but each tool keeps its own. */
  titleId: string;
  title: string;
  body: string;
  continueLabel: string;
  chooseLabel: string;
  onContinue: () => void;
}

/**
 * Said once, when a PDF opens that pdf-lib cannot parse, before any work: it can only be used as
 * pictures (Redact saves it as pictures, Sign rebuilds it as pictures). Mounted inside BasePdfTool, so
 * "Choose another file" is the shell's own Replace, which only opens the picker: the current file's
 * saved work is never touched. Escape, the close button and a click outside count as Continue, never
 * as choosing another file. The tool passes its own words.
 */
export default function PicturesOnlyNotice({ open, titleId, title, body, continueLabel, chooseLabel, onContinue }: PicturesOnlyNoticeProps) {
  const { requestReplace, messages } = useToolShell();
  return (
    <ConfirmDialog
      open={open}
      titleId={titleId}
      title={title}
      confirmLabel={continueLabel}
      cancelLabel={chooseLabel}
      closeLabel={messages?.closeDialog}
      tone="neutral"
      onConfirm={onContinue}
      onCancel={requestReplace}
      onDismiss={onContinue}
    >
      {body}
    </ConfirmDialog>
  );
}
