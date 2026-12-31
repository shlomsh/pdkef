import { useRef, useState } from 'preact/hooks';
import type { VNode } from 'preact';
import ConfirmDialog from '#shell/ConfirmDialog.tsx';
import { forgetDocuments } from '#lib/telemetry/browserTrail.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { noteCleared } from '../lib/cleared.ts';
import { findKeptCopies, removeKeptCopies, type KeptCopies } from '../lib/removeOpenFile.ts';
import type { PlainAction } from '../lib/plainActions.ts';
import { isPracticeFile } from '../lib/practiceFile.ts';
import { useRedactMessages, useRedactShellMessages } from '../state/redactMessagesContext.tsx';

/**
 * Clear: takes the open file out of this browser, after one question (Shlomi, 2026-12-31: people have their own reasons, so
 * the tool lets them). The file, every copy a tool keeps of it, its work, its name and preview go, other tabs with it open empty, and the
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
  const [copies, setCopies] = useState<KeptCopies | null>(null);
  const looking = useRef(false);

  const clear = async () => {
    if (!file || step === 'clearing') return;
    setStep('clearing');
    // Looked for again: the file may have been opened in another tool while the question stood.
    // expected: a copy that cannot be read fails the clearing, which the dialog says
    const found = await findKeptCopies(getFileBytes(), file.name).catch(() => null);
    if (found?.inList && !copies?.inList) {
      setCopies(found);
      return setStep('asking');
    }
    if (!found || !await removeKeptCopies(found)) return setStep('failed');
    onDone({ action: 'clear_file' });
    await forgetDocuments();
    noteCleared(isPracticeFile(file));
    // The new page is another one: it starts at its top.
    history.scrollRestoration = 'manual';
    location.reload();
  };

  const ask = async () => {
    if (!file || looking.current) return;
    looking.current = true;
    onDone({ action: 'press_clear' });
    // Before the question, which has to say when more than this file would go.
    // expected: a failed look only leaves the Merge line out; it is looked for again on yes
    setCopies(await findKeptCopies(getFileBytes(), file.name).catch(() => null));
    looking.current = false;
    setStep('asking');
  };

  return {
    ask: () => { void ask(); } /* reason: it catches everything itself */,
    dialog: (
      <ConfirmDialog
        open={step !== 'closed'}
        titleId="redact-clear-title"
        title={t.question}
        confirmLabel={t.confirm}
        cancelLabel={shell.cancel}
        closeLabel={shell.closeDialog}
        onCancel={() => { if (step !== 'clearing') setStep('closed'); }}
        onConfirm={() => { void clear(); } /* reason: a failure is shown in the dialog */}
      >
        {step === 'failed' ? t.failed : formatMessage(copies?.inList ? `${t.body} ${t.inList}` : t.body, { name: file?.name ?? '' })}
      </ConfirmDialog>
    ),
  };
}
