import { useState } from 'preact/hooks';
import type { VNode } from 'preact';
import ConfirmDialog from '#shell/ConfirmDialog.tsx';
import { forgetDocuments } from '#lib/telemetry/browserTrail.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import type { FileButtonsProps } from '../components/FileButtons.tsx';
import { noteCleared } from '../lib/cleared.ts';
import { removeOpenFile } from '../lib/removeOpenFile.ts';
import type { PlainAction } from '../lib/plainActions.ts';
import { isPracticeFile } from '#lib/handoff/practiceFile.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';

/**
 * Erase file takes the open file out of this browser (Shlomi, 2026-12-31: people have their own
 * reasons, so the tool lets them). The file, its work in every tool, its name and preview go, other tabs with it open empty,
 * and the secret behind its anonymous id is thrown away. Then the page loads again, which is what empties its memory.
 * The button says what it does, so it asks only over work that no copy has.
 */
export default function useClearFile({ file, unsaved, getFileBytes, sendNow, onDone }: {
  file: File | null;
  /** There is work that was not taken since its last change. */
  unsaved: boolean;
  getFileBytes: () => unknown;
  /** Hands over what was noted. Without it the reload takes the last two seconds with it, and the clearing is in them. */
  sendNow: () => void;
  onDone: (did: PlainAction) => void;
}): { buttons: FileButtonsProps; dialog: VNode } {
  const { eraseFile: t } = useRedactMessages().clearing;
  const [asking, setAsking] = useState(false);
  const [step, setStep] = useState<'ready' | 'clearing' | 'failed'>('ready');

  const clear = async () => {
    if (!file || step === 'clearing') return;
    setStep('clearing');
    if (!await removeOpenFile(getFileBytes())) {
      setStep('failed');
      return setAsking(true);
    }
    onDone({ action: 'clear_file' });
    sendNow();
    await forgetDocuments();
    noteCleared(isPracticeFile(file));
    // The new page is another one: it starts at its top.
    history.scrollRestoration = 'manual';
    location.reload();
  };

  return {
    buttons: {
      onNext: () => onDone({ action: 'press_open_another' }),
      onErase: () => {
        if (step === 'clearing') return;
        onDone({ action: 'press_erase' });
        setStep('ready');
        if (!unsaved) void clear(); // reason: the store resolves false instead of rejecting
        else setAsking(true);
      },
    },
    dialog: (
      <ConfirmDialog
        open={asking}
        titleId="redact-clear-title"
        title={t.question}
        confirmLabel={t.confirm}
        cancelLabel={t.keep}
        closeLabel={null}
        onCancel={() => {
          if (step === 'clearing') return;
          onDone({ action: 'cancel_clear' });
          setAsking(false);
        }}
        onConfirm={() => { void clear(); } /* reason: the store resolves false instead of rejecting */}
      >
        {step === 'failed' ? t.failed : formatMessage(t.body, { name: file?.name ?? '' })}
      </ConfirmDialog>
    ),
  };
}
