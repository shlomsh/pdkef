import ConfirmDialog from '#shell/ConfirmDialog.tsx';
import { useRedactMessages, useRedactShellMessages } from '../state/redactMessagesContext.tsx';

/** Asked once, after a PDF that pdf-lib cannot parse fails to export: save the pages as pictures, or leave it. */
export default function RedactPicturesDialog({ open, onConfirm, onCancel }: { open: boolean; onConfirm: () => void; onCancel: () => void }) {
  const t = useRedactMessages();
  const { closeDialog } = useRedactShellMessages();
  return (
    <ConfirmDialog
      open={open}
      titleId="redact-pictures-title"
      title={t.picturesTitle}
      confirmLabel={t.picturesConfirm}
      cancelLabel={t.picturesCancel}
      closeLabel={closeDialog}
      onCancel={onCancel}
      tone="neutral"
      onConfirm={onConfirm}
    >
      {t.picturesBody}
    </ConfirmDialog>
  );
}
