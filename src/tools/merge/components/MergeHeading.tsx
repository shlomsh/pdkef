import type { ComponentChildren } from 'preact';
import HistoryButtons from '#shell/HistoryButtons.tsx';
import OutputName from '#shell/OutputName.tsx';
import { workspaceStyles } from '#shell/pageWorkspace/PageWorkspace.tsx';
import { pagesLabel, skippedLabel } from '#shell/pageWorkspace/pageCounts.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import docStyles from './MergeDocument.module.css';
import type { MergeMessages } from '../messages';
import type { ShellMessages } from '#shell/shellMessages.ts';

interface MergeHeadingProps {
  title: string;
  outputCount: number;
  skippedCount: number;
  stillRendering: boolean;
  renderedCount: number;
  onRename: (next: string) => void;
  onRenamingChange: (renaming: boolean) => void;
  t: MergeMessages;
  sm: ShellMessages;
}

export function MergeHeading({ title, outputCount, skippedCount, stillRendering, renderedCount, onRename, onRenamingChange, t, sm }: MergeHeadingProps) {
  return (
    <h2 class={workspaceStyles['doc-heading']} id="page-grid-heading">
      {/* MERGE-11 (Shlomi's WYSIWYG rebuild, 2026-09-13): the
          visible name IS the editable output file name - one
          span, at rest identical to the old plain heading text,
          that becomes contenteditable in place on click. This
          sr-only lead-in keeps the region announcing what it is
          for anyone not reading the name itself. */}
      <span class="sr-only">{t.documentHeading}</span>
      <OutputName
        name={title}
        label={t.fileNameEditableLabel}
        onRename={onRename}
        onEditingChange={onRenamingChange}
      >
        <span class={workspaceStyles['doc-heading-count']}>
          {' · '}{pagesLabel(outputCount, sm)}
          {skippedCount > 0 ? ` · ${skippedLabel(skippedCount, t)}` : ''}
        </span>
        {stillRendering && (
          <span class={docStyles['doc-heading-progress']}>
            {' · '}{formatMessage(t.renderedCount, { count: renderedCount })}
          </span>
        )}
      </OutputName>
    </h2>
  );
}

interface MergeHeaderStatusProps {
  /** Below 1024px, the quiet Download beside the name (hidden on desktop, where the rail has it). */
  phoneDownload?: ComponentChildren;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  showPickedUp: boolean;
  showShortcuts: boolean;
  t: MergeMessages;
}

export function MergeHeaderStatus({
  phoneDownload, canUndo, canRedo, onUndo, onRedo, showPickedUp, showShortcuts, t,
}: MergeHeaderStatusProps) {
  // The restore sentence wins over the once-only shortcuts hint.
  return (
    <>
      {phoneDownload}
      {/* Below 1024px, Undo and Redo are icons in the tool row under the chips. */}
      <div class={workspaceStyles['header-history']}>
        <HistoryButtons canUndo={canUndo} canRedo={canRedo} onUndo={onUndo} onRedo={onRedo} labels={t} />
      </div>
      {/* The phone's restore sentence is MergeChipBar's (2026-12-17): the
          header is sticky now and must not pin it over the grid. */}
      {!showPickedUp && showShortcuts && (
        <span class={docStyles['shortcuts-hint']} role="status">{t.shortcutsLine}</span>
      )}
    </>
  );
}
