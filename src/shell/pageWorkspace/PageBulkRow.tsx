import { workspaceStyles } from './PageWorkspace.tsx';
import type { PageToolMessages } from './pageToolMessages.ts';

interface PageBulkRowProps {
  onIncludeAll: () => void;
  onSkipAll: () => void;
  onInvert: () => void;
  messages: Pick<PageToolMessages, 'includeAll' | 'skipAll'> & { invertPages: string };
}

/** Include all, skip all and invert: the quiet row of bulk page actions. */
export default function PageBulkRow({ onIncludeAll, onSkipAll, onInvert, messages: t }: PageBulkRowProps) {
  return (
    <div class={workspaceStyles['quiet-row']}>
      <button type="button" class={workspaceStyles['quiet-button']} onClick={onIncludeAll}>{t.includeAll}</button>
      <button type="button" class={workspaceStyles['quiet-button']} onClick={onSkipAll}>{t.skipAll}</button>
      <button type="button" class={workspaceStyles['quiet-button']} onClick={onInvert}>{t.invertPages}</button>
    </div>
  );
}
