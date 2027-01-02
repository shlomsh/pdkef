import type { ComponentChildren } from 'preact';
import { Check } from 'lucide-preact';
import DraftRetentionHint from '#shell/DraftRetentionHint.tsx';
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
  /** "Draft saved" and its like, or null for none. */
  draftStatusLabel: string | null;
  draftHint: string | null;
  showPickedUp: boolean;
  onStartFresh: () => void;
  t: MergeMessages;
  sm: ShellMessages;
}

/** The document's name, and the quiet line about it. */
export function MergeHeading({ title, onRename, onRenamingChange, ...status }: MergeHeadingProps) {
  return (
    <div class={docStyles['name-block']}>
      <MergeName title={title} onRename={onRename} onRenamingChange={onRenamingChange} t={status.t} />
      <MergeStatusLine {...status} />
    </div>
  );
}

function MergeName({ title, onRename, onRenamingChange, t }: Pick<MergeHeadingProps, 'title' | 'onRename' | 'onRenamingChange' | 't'>) {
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
      />
    </h2>
  );
}

/* The quiet line under the name: what the file holds, then where the work
   stands. Both are about the document, so they sit with its name, not among
   the files and the commands on them. Below 1024px the restore sentence has a
   line of its own (MergeRestoreNote); below 768px the skipped and rendered
   figures go, since the grid right under shows both. */
function MergeStatusLine({
  outputCount, skippedCount, stillRendering, renderedCount, draftStatusLabel, draftHint, showPickedUp, onStartFresh, t, sm,
}: Omit<MergeHeadingProps, 'title' | 'onRename' | 'onRenamingChange'>) {
  return (
    <p class={docStyles['status-line']}>
      <span data-output-count>{pagesLabel(outputCount, sm)}</span>
      {skippedCount > 0 && <span class={docStyles['wide-only']} data-skipped-count>{skippedLabel(skippedCount, t)}</span>}
      {stillRendering && <span class={docStyles['wide-only']}>{formatMessage(t.renderedCount, { count: renderedCount })}</span>}
      {showPickedUp ? (
        <span class={docStyles['desktop-only']} data-testid="draft-status">
          {t.pickedUp}{' '}
          <button type="button" class={docStyles['start-fresh-link']} onClick={onStartFresh}>{t.startFresh}</button>
        </span>
      ) : draftStatusLabel && (
        <span class={docStyles['draft-status']} data-testid="draft-status">
          {draftStatusLabel === sm.draftSaved && <Check size={12} strokeWidth={2.5} aria-hidden="true" />}
          <span>{draftStatusLabel}</span>
          {draftHint && <DraftRetentionHint label={draftHint} />}
        </span>
      )}
    </p>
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
        <HistoryButtons canUndo={canUndo} canRedo={canRedo} onUndo={onUndo} onRedo={onRedo} labels={t} icons />
      </div>
      {/* The phone's restore sentence is MergeChipBar's (2026-12-17): the
          header is sticky now and must not pin it over the grid. */}
      {!showPickedUp && showShortcuts && (
        <span class={docStyles['shortcuts-hint']} role="status">{t.shortcutsLine}</span>
      )}
    </>
  );
}
