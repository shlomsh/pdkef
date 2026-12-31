import { useState } from 'preact/hooks';
import type { VNode } from 'preact';
import ConfirmDialog from '#shell/ConfirmDialog.tsx';
import { forgetDocuments } from '#lib/telemetry/browserTrail.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { noteCleared } from '../lib/cleared.ts';
import { removeOpenFile } from '../lib/removeOpenFile.ts';
import type { PlainAction } from '../lib/plainActions.ts';
import { isPracticeFile } from '../lib/practiceFile.ts';
import { useRedactMessages, useRedactShellMessages } from '../state/redactMessagesContext.tsx';

/**
 * Clear: takes the open file out of this browser, after one question (Shlomi, 2026-12-31: people have their own reasons, so
 * the tool lets them). The file, its work in every tool, its name and preview go, other tabs with it open empty, and the
 * secret behind its anonymous id is thrown away. Then the page loads again, which is what empties its memory.
 */
export default function useClearFile({ file, getFileBytes, onDone }: {
  file: File | null;
  getFileBytes: () => unknown;
  onDone: (did: PlainAction) => void;
}): { ask: () => void; dialog: VNode } {
  const { clearFile: t } = useRedactMessages().clearing;
  const shell = useRedactShellMessages();
  const [step, setStep] = useState<'closed' | 'asking' | 'clearing' | 'failed'>('closed');

  const clear = async () => {
    if (!file || step === 'clearing') return;
    setStep('clearing');
    if (!await removeOpenFile(getFileBytes())) return setStep('failed');
    onDone({ action: 'clear_file' });
    await forgetDocuments();
    noteCleared(isPracticeFile(file));
    // The new page is another one: it starts at its top.
    history.scrollRestoration = 'manual';
    location.reload();
  };

  return {
    ask: () => {
      onDone({ action: 'press_clear' });
      setStep('asking');
    },
    dialog: (
      <ConfirmDialog
        open={step !== 'closed'}
        titleId="redact-clear-title"
        title={t.question}
        confirmLabel={t.confirm}
        cancelLabel={shell.cancel}
        closeLabel={shell.closeDialog}
        onCancel={() => { if (step !== 'clearing') setStep('closed'); }}
        onConfirm={() => { void clear(); } /* reason: the store resolves false instead of rejecting */}
      >
        {step === 'failed' ? t.failed : formatMessage(t.body, { name: file?.name ?? '' })}
      </ConfirmDialog>
    ),
  };
}
