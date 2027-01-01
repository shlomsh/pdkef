import { useRef, useState } from 'preact/hooks';
import { forgetDocuments } from '#lib/telemetry/browserTrail.ts';
import { replacedKeptLine } from '#editor/workspace/loadPdf.ts';
import { clearReplacedFile } from '../lib/removeOpenFile.ts';
import { reportFileSize } from '#lib/telemetry/productAnalytics.ts';
import { useEditorFileSession } from '#editor-ui/hooks/useEditorFileSession.ts';
import { getAppStyle, getEditorPreference } from '#editor/workspace/preferenceStore.ts';
import { isDraftElement } from '#editor/registry/draftValidation.ts';
import type { NeedsUnlockKind } from '#shell/NeedsUnlock.tsx';
import { resolveBrush } from '../components/BrushControls.tsx';
import { resolveWhiteoutColor, resolveRedactBlurStrength } from '../lib/redactStyle.ts';
import { isDirty, type RedactAction, type RedactState } from '../state/redactState.ts';
import type { RedactElement } from '../lib/redactElements.ts';
import { isSaving } from '../lib/saveStep.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import type { EditorLoadLines } from '#shell/shellMessages.ts';
import { redactSessionMessages } from '../lib/sessionMessages.ts';
import useDocumentTrail from './useDocumentTrail.ts';
import useLeftReport from './useLeftReport.ts';
import usePageActions from './usePageActions.ts';
import type { ActionLog } from '../lib/actionLog.ts';

// RED-14: RedactElement itself now lives in redactElements.ts (see its
// own comment there for why it isn't just RedactElement, and why that's also
// what lets useDeleteTool.ts/useLinkedBoxes.ts import it without a cycle).

const REDACT_ELEMENT_TYPES: ReadonlySet<string> = new Set<string>(['whiteout', 'blackout', 'blur', 'delete', 'blurStroke', 'whiteoutStroke']);

function isRedactElement(value: unknown): value is RedactElement {
  return isDraftElement(value) && REDACT_ELEMENT_TYPES.has(value.type);
}

/**
 * The file session (load, add, recents, unique ids, draft, "Open with") is shared
 * with Sign; this is Redact's side of it. `resetForNewFile` clears what belongs to
 * the file just left (the Delete tool's lifts, the Find panel), which live in hooks
 * declared after this one.
 */
export default function useRedactFileSession({ state, dispatch, setAnnouncement, setNeedsUnlock, resetForNewFile, shellLines, log }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  setAnnouncement: (message: string) => void;
  setNeedsUnlock: (kind: NeedsUnlockKind | null) => void;
  resetForNewFile: () => void;
  /** The shell's lines for a load that failed with the file fine (offline, the reader not loaded), in the island's language. */
  shellLines: EditorLoadLines;
  log: ActionLog;
}) {
  const t = useRedactMessages();
  const { file, pdfDocument } = state.document;
  const { onKept, onRead, onVisibility } = useDocumentTrail(state, log.know);
  // Before the session below, which takes away the marks that say a file is on its way.
  usePageActions(!!file);
  useLeftReport(state, () => {
    onVisibility();
    if (file) log.note(file, { action: document.visibilityState === 'hidden' ? 'hide_page' : 'show_page' }, state.edits.elements.length);
    log.flush();
  });
  // The size of the file being opened, kept for onDocument, which is not handed the file.
  const openingBytes = useRef(0);
  // The skips the file opened with: any other array is a skip made since, which the draft has to keep (PDK-186).
  const openedSkips = useRef(state.skippedPlaces);
  // loadPdf.ts reports a coarse status; each one is its own transition here.
  const setLoadStatus = (next: 'loading' | 'editing' | 'error') =>
    dispatch({ type: next === 'loading' ? 'FILE_LOAD_STARTED' : next === 'editing' ? 'FILE_LOADED' : 'FILE_LOAD_FAILED' });

  // "Done with this file", then another one: the old file is cleared once the new one is open. Until then it is the only copy of
  // the person's work, so a new one that cannot open leaves it in recents, as any replaced file.
  const agreed = useRef<{ file: File; bytes: unknown; marks: number } | null>(null);
  const leaving = useRef<typeof agreed.current>(null);
  const [notCleared, setNotCleared] = useState<string | null>(null);
  const clearLeft = async () => {
    const left = leaving.current;
    leaving.current = null;
    if (!left) return;
    const did = await clearReplacedFile(left.bytes, session.fileBytesRef.current);
    if (did === 'failed') return setNotCleared(left.file.name);
    if (did === 'same') return;
    log.note(left.file, { action: 'clear_file', then: 'another' }, left.marks);
  };

  const session = useEditorFileSession<RedactElement>({
    tool: 'redact',
    file,
    pdfDocument,
    // The draft waits while a copy is made: nothing changes meanwhile.
    status: isSaving(state.save) ? 'saving' : state.document.status,
    setLoadStatus,
    setAnnouncement,
    opensImages: true,
    messages: redactSessionMessages(t, shellLines),
    onNeedsUnlock: setNeedsUnlock,
    initialize: ({ file: selected, preset, restored }) => {
      setNeedsUnlock(null);
      setNotCleared(null);
      openingBytes.current = selected.size;
      // A lift from the last file must never show over this one, and a new file starts clean:
      // RED-39: no tool armed, nothing selected, Find closed with its term.
      resetForNewFile();
      // RED-40: a restored document keeps its own colour and strength.
      const brush = resolveBrush(preset.carried, getAppStyle());
      const color = resolveWhiteoutColor(preset.carried, getAppStyle(), getEditorPreference('lastWhiteoutColor'));
      const strength = resolveRedactBlurStrength(preset.carried, getAppStyle(), getEditorPreference('lastBlurStrength'));
      const skipped = preset.skipped ?? [];
      openedSkips.current = skipped;
      // A restored draft has no redoable future - future is never persisted.
      dispatch({
        type: 'FILE_INITIALIZED', file: selected, restored, elements: preset.elements || [], past: preset.actionHistory,
        carried: preset.carried, details: preset.details ?? {}, skipped, brush, activeColor: color, activeBlurStrength: strength,
      });
    },
    onDocument: async (doc, isCurrent) => {
      if (!isCurrent()) return;
      dispatch({ type: 'DOCUMENT_READY', pdfDocument: doc, numPages: doc.numPages });
      reportFileSize('redact', { bytes: openingBytes.current, pages: doc.numPages });
      await clearLeft();
    },
    onKept,
    draft: {
      elements: state.edits.elements,
      actionHistory: state.edits.history.past,
      carried: state.tool.carried,
      details: state.edits.details,
      skipped: state.skippedPlaces,
      isDirty: isDirty(state) || state.skippedPlaces !== openedSkips.current,
      isElement: isRedactElement,
    },
  });
  return {
    ...session,
    onRead,
    handleFilesAdded: async (files: FileList | File[]) => {
      const left = agreed.current;
      agreed.current = null;
      leaving.current = left;
      // Before the new file is read: its anonymous ids are made from the new secret, here and after a reload.
      if (left) await forgetDocuments();
      await session.handleFilesAdded(files);
      // However this one ended, a later file was not agreed to.
      if (leaving.current === left) leaving.current = null;
    },
    /** The person is done with the open file: the next one picked takes its place and it is cleared. */
    clearOnceReplaced: () => { agreed.current = file && { file, bytes: session.fileBytesRef.current, marks: state.edits.elements.length }; },
    /** Over the new file: the old one could not be removed, and where it is. */
    notClearedLine: notCleared && replacedKeptLine(notCleared, redactSessionMessages(t, shellLines).load),
  };
}
