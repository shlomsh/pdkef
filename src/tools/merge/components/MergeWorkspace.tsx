import type { ComponentChildren, ComponentProps, ComponentType, RefObject } from 'preact';
import type { Dispatch } from 'preact/hooks';
import ToolShellBridge from '#shell/ToolShellBridge.tsx';
import UndoChip from '#shell/UndoChip.tsx';
import { draftHintOf } from '#shell/DraftRetentionHint.tsx';
import PageWorkspace from '#shell/pageWorkspace/PageWorkspace.tsx';
import type { PageGridProps } from '#shell/pageGrid/PageGrid.tsx';
import type { useDownloadFlow } from '#shell/pageWorkspace/useDownloadFlow.ts';
import type { ShellMessages } from '#shell/shellMessages.ts';
import { readSourceBytes } from '../lib/sourceBytes.ts';
import type { FileEntry } from '../lib/mergeModel.ts';
import type { PreparedMerge } from '../hooks/usePreparedMerge.ts';
import type { MergeMessages } from '../messages';
import type { MergeAction, MergeState } from '../state/mergeState.ts';
import type { FailedFile, OrderMenu } from '../lib/mergeView.ts';
import MergeChipBar, { MergePhoneDownload, MergeRestoreNote } from './MergeChipBar.tsx';
import MergePhoneControls from './MergePhoneControls.tsx';
import { MergeHeading, MergeHeaderStatus } from './MergeHeading.tsx';
import { MergeRailContentSlot, MergeRailNoteSlot, MergeRailPinnedSlot } from './MergeRailSlots.tsx';
import MergeNotices from './MergeNotices.tsx';

export interface MergeWorkspaceProps extends FailedFile {
  entries: FileEntry[];
  plan: PageGridProps['plan'];
  /** The order menu; null while there is one file and nothing to order. */
  order: OrderMenu | null;
  onOrderChange: (value: string) => void;
  /** Mixed pages were just put back by file: offer the order they had. */
  showGroupedChip: boolean;
  state: MergeState;
  dispatch: Dispatch<MergeAction>;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onPlanChange: PageGridProps['onPlanChange'];
  announce: (message: string) => void;
  PageGrid: ComponentType<PageGridProps> | null;
  workspaceReady: boolean;
  layoutRef: (el: HTMLDivElement | null) => void;
  /** The frame the linked highlight listens on: chips, pages and rail rows. */
  linkRootRef: (el: HTMLDivElement | null) => void;
  documentRef: RefObject<HTMLDivElement>;
  chipListRef: RefObject<HTMLUListElement>;
  listRef: RefObject<HTMLUListElement>;
  stripRef: RefObject<HTMLUListElement>;
  grouped: boolean;
  canReorderFiles: boolean;
  title: string;
  fileName: string;
  detail: string;
  outputCount: number;
  downloadFlow: ReturnType<typeof useDownloadFlow>;
  prepared: PreparedMerge;
  rating: ComponentChildren;
  lockedView: boolean;
  needsUnlock: ComponentProps<typeof MergeNotices>['needsUnlock'];
  probeSettled: boolean;
  /** PDK-163: the line shown when the device ran out of memory. */
  shortage: string | null;
  otherError: boolean;
  unlockHref: string;
  draftStatusLabel: string | null;
  onRemove: (id: number) => void;
  onTryAgain: () => void;
  onRowKeyDown: (event: KeyboardEvent, id: number) => void;
  onRowClick: (id: number) => void;
  onRename: (next: string) => void;
  onPageNumbersChange: (event: Event) => void;
  onRenderedCountChange: (count: number) => void;
  onFirstKeyboardFocus: () => void;
  onInstall: () => void;
  t: MergeMessages;
  sm: ShellMessages;
}

/** The loaded workspace: phone chrome, heading, the rail and the page grid. Presentational only. */
export default function MergeWorkspace(p: MergeWorkspaceProps) {
  const { state, entries, plan, t, sm, PageGrid } = p;
  const renderTotal = plan.length;
  return (
    <ToolShellBridge>
      {({ requestReplace, requestClear }) => (
        <PageWorkspace
          rootAttrs={{
            'data-merge-workspace-ready': p.workspaceReady ? '' : undefined,
            'data-merge-restored-workspace': state.isRestoredWorkspace || undefined,
          }}
          layoutRef={p.layoutRef}
          rootRef={p.linkRootRef}
          documentRef={p.documentRef}
          headingFirst
          phoneBar={(
            <MergeChipBar
              entries={entries}
              chipListRef={p.chipListRef}
              onRemove={p.onRemove}
              t={t}
            />
          )}
          phoneControls={(
            <MergePhoneControls
              order={p.order}
              onOrderChange={p.onOrderChange}
              canUndo={p.canUndo}
              canRedo={p.canRedo}
              onUndo={p.onUndo}
              onRedo={p.onRedo}
              history={!p.lockedView}
              onClear={requestClear}
              onAdd={requestReplace}
              t={t}
              sm={sm}
            />
          )}
          /* Coarse pointer only (CSS-gated, PageWorkspace.module.css): the
             chip row and the page grid below both drag on press-and-hold
             (SortableJS's delayOnTouchOnly), with no grip icon standing in
             for the gesture the way the desktop rail's handle does, so
             nothing tells a phone that dragging works at all. Gated on
             having something worth reordering, same threshold as the
             desktop rail's own Sort control. */
          touchHint={(entries.length > 1 || p.outputCount > 1) && t.touchDragHint}
          hintNote={state.showPickedUpSentence && <MergeRestoreNote onStartFresh={requestClear} t={t} />}
          keepHintLine={state.isRestoredWorkspace}
          heading={p.lockedView ? null : (
            <MergeHeading
              title={p.title}
              outputCount={p.outputCount}
              skippedCount={plan.length - p.outputCount}
              stillRendering={renderTotal > 0 && state.renderedCount < renderTotal}
              renderedCount={state.renderedCount}
              onRename={p.onRename}
              onRenamingChange={(renaming) => p.dispatch({ type: 'RENAMING_CHANGED', renaming })}
              draftStatusLabel={p.draftStatusLabel}
              draftHint={state.draftModuleFailed ? null : draftHintOf(state.draftSaveState, sm)}
              showPickedUp={state.showPickedUpSentence}
              onStartFresh={requestClear}
              t={t}
              sm={sm}
            />
          )}
          headerStatus={p.lockedView ? null : (
            <MergeHeaderStatus
              phoneDownload={(
                <MergePhoneDownload
                  downloadFlow={p.downloadFlow}
                  prepared={p.prepared}
                  fileName={p.fileName}
                  detail={p.detail}
                  t={t}
                  rating={p.rating}
                />
              )}
              canUndo={p.canUndo}
              canRedo={p.canRedo}
              onUndo={p.onUndo}
              onRedo={p.onRedo}
              showPickedUp={state.showPickedUpSentence}
              showShortcuts={state.showShortcutsHint}
              t={t}
            />
          )}
          railContent={<MergeRailContentSlot p={p} requestReplace={requestReplace} requestClear={requestClear} />}
          railNote={<MergeRailNoteSlot p={p} />}
          railPinned={<MergeRailPinnedSlot p={p} requestReplace={requestReplace} />}
        >
          <MergeNotices
            needsUnlock={p.needsUnlock}
            probeSettled={p.probeSettled}
            failedEntry={p.failedEntry}
            failedReason={p.failedReason}
            shortage={p.shortage}
            otherError={p.otherError}
            unlockHref={p.unlockHref}
            onRemove={p.onRemove}
            onTryAgain={p.onTryAgain}
            t={t}
            offlineNotReady={sm.offlineNotReady}
          />

          {!p.needsUnlock && PageGrid && plan.length > 0 && (
            <PageGrid
              sources={entries}
              readBytes={readSourceBytes}
              plan={plan}
              onPlanChange={p.onPlanChange}
              announce={p.announce}
              messages={t}
              labelledBy="page-grid-heading"
              grouped={p.grouped}
              labelSources
              gridRef={p.stripRef}
              onRenderedCountChange={p.onRenderedCountChange}
              onFirstKeyboardFocus={p.onFirstKeyboardFocus}
            />
          )}

          {p.showGroupedChip && <UndoChip message={t.pagesGrouped} undoLabel={t.bringOrderBack} onUndo={p.onUndo} />}
        </PageWorkspace>
      )}
    </ToolShellBridge>
  );
}
