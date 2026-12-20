import type { SlowOpen } from '#lib/pdf/slowOpen.ts';
import pdfToolStyles from './PdfTool.module.css';
import { SlowOpenActions, useToolShell } from './ToolShell.tsx';
import { englishShellMessages } from './shellMessages.ts';

const SENTENCE = { reader: 'slowOpenReader', file: 'slowOpenFile', 'large-file': 'slowOpenLargeFile', 'not-kept': 'slowOpenNotKept' } as const;

/**
 * An open that is taking long (PDK-144). It is still going and the file opens by itself when it is ready, so this is
 * not an error. Reload is offered only where it can help: a file being read would start over. The live region stays
 * mounted, so a screen reader hears the card arrive.
 */
export default function SlowOpenCard({ why, onReload }: { why: SlowOpen | null; onReload: () => void }) {
  const { messages = englishShellMessages } = useToolShell();
  return (
    <div role="status" data-slow-open={why ?? undefined}>
      {why && (
        <div class={`${pdfToolStyles['hint-message']} ${pdfToolStyles.alone}`}>
          {messages[SENTENCE[why]]}
          <SlowOpenActions onReload={why === 'reader' || why === 'not-kept' ? onReload : null} />
        </div>
      )}
    </div>
  );
}
