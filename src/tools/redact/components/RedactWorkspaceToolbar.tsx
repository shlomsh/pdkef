import DriveSaveMenu from '#shell/DriveSaveMenu.tsx';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import type { ComponentChildren } from 'preact';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { canRedo as canRedoOf, restoredNoteVisible, type RedactAction, type RedactState } from '../state/redactState.ts';
import { finishStatusText, isBusy } from '../lib/finishState.ts';
import { isSaving } from '../lib/saveStep.ts';
import type { RedactArming } from '../hooks/useRedactArming.ts';
import type { RedactEditing } from '../hooks/useRedactEditing.ts';
import type { RedactPages } from '../hooks/useRedactPages.ts';
import type { RedactFind } from '../hooks/useRedactFind.ts';
import type { RedactFinishState } from '../hooks/useRedactFinish.ts';
import type useRedactExport from '../hooks/useRedactExport.ts';
import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';
import type { PlacesLeft } from '../hooks/usePlacesLeft.ts';
import useClearFile from '../hooks/useClearFile.tsx';
import type { SaveAskState } from '../hooks/useSaveAsk.ts';
import RedactToolbar from './RedactToolbar.tsx';
import FindBar from './FindBar.tsx';
import BrushControls from './BrushControls.tsx';
import RedactDoneStrip from './RedactDoneStrip.tsx';
import SaveProgress, { SaveProgressLine } from './SaveProgress.tsx';
import DoneStrip from '#shell/DoneStrip.tsx';
import type { OfferedVideo } from '#shell/VideoOffer.tsx';


/** The toolbar with its find bar, brush controls and (once saved) the done strip slotted in. */
export default function RedactWorkspaceToolbar({ state, dispatch, setAnnouncement, pages, arming, editing, findKit, exp, finish, hold = null, ask = null, closeDone = finish.closeStrip, first, left = null, video, getFileBytes }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  setAnnouncement: (message: string) => void;
  pages: RedactPages;
  arming: RedactArming;
  editing: RedactEditing;
  findKit: RedactFind;
  exp: ReturnType<typeof useRedactExport>;
  finish: RedactFinishState;
  /** PDK-179: the copy the check held back (RedactHold's HeldCopy), or null. */
  hold?: ComponentChildren;
  /** PDK-186: where the words still are, for a save pressed here (SaveNote), or null; `first` asks it. */
  ask?: ComponentChildren;
  /** Closes the Saved message with the note in it. */
  closeDone?: () => void;
  first: SaveAskState['first'];
  /** PDK-186: places with the same words still undecided (usePlacesLeft). */
  left?: PlacesLeft | null;
  video?: OfferedVideo;
  getFileBytes: () => unknown;
}) {
  const t = useRedactMessages();
  const { activeStyle, toolLocked, activeColor, brush, eyedropping } = state.tool;
  const { undoAction } = state.edits;
  const { showStrip, showSaving, drive, finishFacts: facts } = finish;
  // PDK-171: the progress lives outside the reducer; only the bar and this line re-render on it.
  const saving = { progress: exp.progress, fileName: facts.fileName };
  const { find, redactMatches } = findKit;

  const clearing = useClearFile({ file: state.document.file, getFileBytes, onDone: (did) => dispatch({ type: 'NOTED', did }) });

  return (
    <>
    {clearing.dialog}
    <RedactToolbar
      tool={{ active: activeStyle, locked: toolLocked, set: arming.setTool, brushMode: arming.brushKind !== null, removeSelected: editing.removeSelected }}
      announce={setAnnouncement}
      onClear={clearing.ask}
      fullscreen={{ active: pages.isFullscreenActive, toggle: pages.toggleFullscreen }}
      output={{
        download: first({ action: 'download', at: 'toolbar' }, finish.handleToolbarDownload),
        prepareShare: first({ action: 'share', at: 'toolbar' }, () => { finish.startedIn('toolbar'); void exp.handleSavePdf('share'); } /* reason: exportRedacted catches and reports its own failure */),
        share: exp.handleSharePdf,
        canShare: exp.canSharePdf,
        shareReady: exp.shareReady,
        exporting: isSaving(state.save),
        downloadConfirmed: finish.downloadConfirmed,
        // A new menu when the question comes: the open one would hang over it.
        downloadMenu: <DriveSaveMenu key={String(state.asking !== null)} drive={{ ...drive, save: first({ action: 'handoff', at: 'toolbar', to: 'drive' }, (...args: Parameters<typeof drive.save>) => { finish.startedIn('toolbar'); return drive.save(...args); }) }} />,
        left,
      }}
      history={{ entries: state.edits.history.past, undo: editing.undoLast, redo: editing.redoLast, canRedo: canRedoOf(state) }}
      undoChip={{
        action: undoAction && {
          message: undoAction.message,
          extra: undoAction.extra && {
            label: undoAction.extra.label,
            // Pressing it spends the chip, like Undo; the action it runs may register its own.
            onSelect: () => { const run = undoAction.extra!.onSelect; editing.clearUndoChip(); run(); },
          },
        },
        run: editing.runUndoChip,
      }}
      elementsCount={state.edits.elements.length}
      picture={exp.picture !== null}
      picturesOnly={state.document.picturesOnly}
      status={{
        message: showStrip || showSaving ? null : isBusy(facts) ? <SaveProgressLine {...saving} /> : finishStatusText(facts, t),
        welcomeTip: state.document.showWelcomeTip,
        restoredNote: restoredNoteVisible(state),
        video,
      }}
      find={{
        open: find.open,
        toggle: () => find.setOpen(!find.open),
        bar: find.open && (
          <FindBar
            term={find.term}
            preset={find.preset}
            onTermChange={find.setTerm}
            onPresetChange={find.setPreset}
            summary={find.summary}
            onPrev={find.prev}
            onNext={find.next}
            redactStyle={find.redactStyle}
            onRedactStyleChange={find.setRedactStyle}
            onRedactCurrent={() => { if (find.current) redactMatches([find.current]); }}
            onRedactAll={() => redactMatches(find.openMatches)}
            onClose={() => find.setOpen(false)}
          />
        ),
      }}
      slots={{
        brushControls: (tool, hung, faded) => (
          <BrushControls
            tool={tool}
            settings={brush}
            onSettings={(next) => {
              arming.changeBrush(next);
              recordAction('change_setting');
              // RED-70: a pick from the submenu arms its tool in the same step.
              if (activeStyle !== tool) arming.setTool(tool);
            }}
            color={activeColor}
            onColor={(color) => { arming.rememberColor(color); recordAction('change_setting'); }}
            eyedropping={eyedropping === 'brush'}
            onToggleEyedropper={() => dispatch({ type: 'EYEDROPPER_TOGGLED', target: 'brush' })}
            hung={hung}
            faded={faded}
          />
        ),
        // PDK-179: a toolbar Download the check held shows the hold where the person is looking.
        doneStrip: showSaving ? (
          <DoneStrip label={t.savingLabel} data-redact-saving-strip><SaveProgress {...saving} /></DoneStrip>
        ) : showStrip && hold ? (
          <DoneStrip label={t.checkLabel} closeLabel={t.doneStripClose} onClose={finish.closeStrip} data-redact-hold-strip>
            {hold}
          </DoneStrip>
        ) : showStrip && facts.phase === 'saved' ? (
          <RedactDoneStrip
            facts={facts}
            handoffBusy={exp.handoffBusy}
            handoffFailed={state.handoffFailed}
            onHandoff={first({ action: 'handoff', at: 'toolbar' }, (tool: RedactHandoffTarget) => { finish.startedIn('toolbar'); void exp.requestHandoff(tool); /* reason: requestHandoff catches its own failure and shows the hand-off error */ })}
            onClose={closeDone}
            note={ask}
            picture={exp.picture}
          />
        ) : ask,
        // PDK-204: on touch, an armed Blur or Whiteout must not hide what the person has to read.
        stripFirst: Boolean(ask) || showSaving || (showStrip && Boolean(hold || facts.unchecked || facts.unread || facts.cleaned)),
      }}
      peek={{ active: arming.peekAll, onChange: arming.setPeekAll }}
    />
    </>
  );
}
