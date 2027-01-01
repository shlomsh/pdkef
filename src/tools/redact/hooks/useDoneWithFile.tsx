import { useState } from 'preact/hooks';
import type { VNode } from 'preact';
import ConfirmDialog from '#shell/ConfirmDialog.tsx';
import { useToolShell } from '#shell/ToolShell.tsx';
import { forgetDocuments } from '#lib/telemetry/browserTrail.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { noteCleared } from '../lib/cleared.ts';
import { removeOpenFile } from '../lib/removeOpenFile.ts';
import type { PlainAction } from '../lib/plainActions.ts';
import { isPracticeFile } from '#lib/handoff/practiceFile.ts';
import { useRedactMessages, useRedactShellMessages } from '../state/redactMessagesContext.tsx';

/**
 * "Done with this file": one question with two answers, and both take the open file out of this browser (Shlomi, 2026-12-31:
 * people have their own reasons, so the tool lets them). The file, its work in every tool, its name and preview go, other
 * tabs with it open empty, and the secret behind its anonymous id is thrown away.
 *
 * "Just clear it" then loads the page again, which is what empties its memory. "Open another file" opens the picker, and the
 * old file goes once the new one is open (`useRedactFileSession`): closing the picker changes nothing.
 */
export default function useDoneWithFile({ file, getFileBytes, clearOnceReplaced, sendNow, onDone }: {
  file: File | null;
  getFileBytes: () => unknown;
  clearOnceReplaced: () => void;
  /** Hands over what was noted. Without it the reload takes the last two seconds with it, and these are in them. */
  sendNow: () => void;
  onDone: (did: PlainAction) => void;
}): { ask: () => void; dialog: VNode } {
  const { clearFile: t } = useRedactMessages().clearing;
  const shell = useRedactShellMessages();
  const { requestReplace } = useToolShell();
  const [step, setStep] = useState<'closed' | 'asking' | 'clearing' | 'failed'>('closed');
  const chose = (choice: 'clear' | 'another' | 'cancel') => onDone({ action: 'choose_after_done', choice });

  const clear = async () => {
    if (!file || step === 'clearing') return;
    chose('clear');
    setStep('clearing');
    if (!await removeOpenFile(getFileBytes())) return setStep('failed');
    onDone({ action: 'clear_file', then: 'nothing' });
    sendNow();
    await forgetDocuments();
    noteCleared(isPracticeFile(file));
    // The new page is another one: it starts at its top.
    history.scrollRestoration = 'manual';
    location.reload();
  };
  const openAnother = () => {
    if (step === 'clearing') return;
    chose('another');
    setStep('closed');
    requestReplace(clearOnceReplaced);
  };
  const cancel = () => {
    if (step === 'clearing') return;
    chose('cancel');
    setStep('closed');
  };

  return {
    ask: () => {
      onDone({ action: 'press_done' });
      setStep('asking');
    },
    dialog: (
      <ConfirmDialog
        open={step !== 'closed'}
        titleId="redact-done-title"
        title={t.question}
        confirmLabel={t.another}
        cancelLabel={t.justClear}
        closeLabel={shell.closeDialog}
        tone="neutral"
        onCancel={() => { void clear(); } /* reason: the store resolves false instead of rejecting */}
        onConfirm={openAnother}
        onDismiss={cancel}
      >
        {step === 'failed' ? t.failed : formatMessage(t.body, { name: file?.name ?? '' })}
      </ConfirmDialog>
    ),
  };
}
