import { useEffect, useState } from 'preact/hooks';
import { onSaveWaiting, type WaitingSave } from '#lib/output/homeScreenSave.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import ConfirmDialog from './ConfirmDialog.tsx';
import FileName from './FileName.tsx';
import type { ShellMessages } from './shellMessages';

/**
 * PDK-200: in the app opened from the iPhone Home Screen, Download opens the share sheet, and iOS opens that only
 * straight from a tap. A file that took a while to make has outlived its tap, so this asks for one more.
 */
export default function SaveReadyDialog({ messages: sm }: { messages: ShellMessages }) {
  const [waiting, setWaiting] = useState<WaitingSave | null>(null);
  useEffect(() => onSaveWaiting(setWaiting), []);
  const [before, after] = formatMessage(sm.saveReadyBody, { file: '\u0000' }).split('\u0000');
  return (
    <ConfirmDialog
      open={!!waiting}
      titleId="save-ready-title"
      title={sm.saveReadyTitle}
      confirmLabel={sm.saveReadyConfirm}
      cancelLabel={sm.cancel}
      closeLabel={sm.closeDialog}
      onCancel={() => waiting?.cancel()}
      onConfirm={() => waiting?.save()}
      tone="neutral"
    >
      {before}{waiting && <FileName name={waiting.fileName} />}{after}
    </ConfirmDialog>
  );
}
