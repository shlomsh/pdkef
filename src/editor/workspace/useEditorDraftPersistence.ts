import { useEffect, useMemo, useRef } from 'preact/hooks';
import { clearDraftHintAttribute, useDraftPersistence } from '#lib/drafts/useDraftPersistence.js';
import { draftRecordProblem, migrateDraftRecord, validateDraftRecord } from '../registry/draftValidation.ts';
import type { ActionHistoryEntry, HistoryElement } from '../model/actionHistory.ts';
import type { DraftDrops, DetailEdits } from '../registry/draftValidation.ts';
import type { PageTurns } from '../geometry/pageTurn.ts';
import type { DocumentStyle } from '../model/documentStyle.ts';
import { editorName } from './editorName.ts';
import { WorkError } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { deleteDraft, peekHandoff, type HandoffRecord } from '#lib/drafts/draftStore.ts';
import { DRAFT_SCHEMA_VERSION, isFromNewerVersion } from '#lib/drafts/draftPolicy.js';
import { markHandoffArrival, reportHandoffEmpty } from '#lib/handoff/useHandoffIntake.ts';
import { markArrival } from '#lib/handoff/fileArrival.ts';
import { settleHandoff } from '#lib/handoff/settleHandoff.ts';
import { clearHandoffPending, releaseHandoffPending, releaseHandoffPendingWhenLoaded } from '#lib/handoff/handoffPending.ts';

/** Saved work that cannot be shown at all: it is removed, the PDF stays in recents. */
class SavedWorkRejected extends WorkError {
  constructor(tool: string, facts: { bytes: number | 'unknown'; check: string; schema: number | string; marks: number }) {
    super(`${tool}SavedWorkRejected`, 'saved work could not be read and was removed', { op: 'check', ...facts });
  }
}

/** A restore that left some marks or Undo steps behind; the next save keeps only the rest. */
class SavedMarksDropped extends WorkError {
  constructor(tool: string, { marks, types, checks, undoSteps }: DraftDrops, bytes: number, schema: number | string) {
    super(`${tool}SavedMarksDropped`, 'some saved work failed its checks and was left out', {
      op: 'check', bytes, schema, marks_dropped: marks, undo_dropped: undoSteps,
      types: types.join('+').slice(0, 64), checks: checks.join('+').slice(0, 64),
    });
  }
}

export interface UseEditorDraftPersistenceOptions<TElement extends HistoryElement> {
  tool: string;
  file: File | null;
  fileBytes: ArrayBuffer | null;
  elements: TElement[];
  actionHistory: ActionHistoryEntry<TElement>[];
  /** The document-carried style (SIGN-33). Sign's whole style; Redact carries
   * only its brush mode and size (RED-32), and only once the person chose. */
  carried?: Partial<DocumentStyle> | null;
  /** RED-59: Redact's edits to the file's details. Sign passes none. */
  details?: DetailEdits;
  /** PDK-186: places skipped in Redact. Sign passes none. */
  skipped?: readonly string[];
  /** SIGN-43: Sign's page turns. Redact passes none. */
  pageTurns?: PageTurns;
  /** The file's own annotations were read out into elements, so a restore must take them out again. */
  readBack?: boolean;
  status: string;
  /** Explicitly supplied by the editor's document baseline/revision contract. */
  isDirty: boolean;
  loadStartedRef: { current: boolean };
  loadPdf: (
    file: File,
    fileBytes: ArrayBuffer,
    initialState: EditorDraftInitialState<TElement>,
    restored: boolean,
  ) => void;
  isElement: (value: unknown) => value is TElement;
}

export interface EditorDraftInitialState<TElement extends HistoryElement> {
  elements: TElement[];
  actionHistory: ActionHistoryEntry<TElement>[];
  /** SIGN-33 (Sign) and RED-32 (Redact's brush); absent for a fresh pick. */
  carried?: Partial<DocumentStyle>;
  /** RED-59: Redact only. */
  details?: DetailEdits;
  /** PDK-186: Redact only. */
  skipped?: readonly string[];
  /** SIGN-43: Sign only. */
  pageTurns?: PageTurns;
  /** This work holds annotations read out of the file (see the option of the same name). */
  readBack?: boolean;
  /** Reopened from this tool's saved work, so it is on the device already; absent for a pick and for a hand-off (PDK-144). Once the file is read, true only where this tool has work of its own on it. */
  saved?: boolean;
}

/**
 * Shared crash-recovery wiring for editor tools. It deliberately leaves each
 * tool's store and loader callback intact while centralizing first-wins draft
 * restore behavior.
 */
export function useEditorDraftPersistence<TElement extends HistoryElement>({
  tool,
  file,
  fileBytes,
  elements,
  actionHistory,
  carried,
  details,
  skipped,
  pageTurns,
  readBack,
  status,
  isDirty,
  loadStartedRef,
  loadPdf,
  isElement,
}: UseEditorDraftPersistenceOptions<TElement>) {
  // Rebuild a File from a stored record - handoffs and drafts carry the same
  // fileName/fileType/fileBytes triple, because a File handle does not survive a
  // navigation and both have to cross one.
  // HERO-02: the pre-paint script held the page back for a hand-off. It is released once the editor
  // shows the document, at once when there was nothing to take, and on unmount before either.
  const cancelReleaseRef = useRef<() => void>(() => {});
  useEffect(
    () => () => {
      cancelReleaseRef.current();
      releaseHandoffPending();
    },
    [],
  );

  // peekHandoff only returns a valid record, and an editor tool is only handed a single-file one.
  const fileFrom = (record: HandoffRecord) =>
    new File([record.fileBytes as ArrayBuffer], record.fileName as string, { type: record.fileType || 'application/pdf' });

  // `extra` participates in the autosave revision. Keep its identity tied to
  // actual history/carried-value changes, otherwise a save-state rerender
  // would look like a new edit and schedule another write forever. Redact
  // passes `carried` only after an explicit brush choice.
  const extra = useMemo(
    () => ({
      actionHistory,
      carried: carried ?? undefined,
      ...(details ? { details } : {}),
      ...(skipped ? { skipped } : {}),
      ...(pageTurns ? { pageTurns } : {}),
      ...(readBack ? { readBack: true } : {}),
    }),
    [actionHistory, carried, details, skipped, pageTurns, readBack],
  );

  return useDraftPersistence({
    tool,
    enabled: true,
    file,
    fileBytes,
    elements,
    extra,
    status,
    isDirty,
    // A pending handoff is a file the user dropped on the home page one
    // navigation ago, so it opens ahead of any draft. Resolving it *before*
    // loadDraft rather than racing it is what makes that deterministic: both are
    // async, and whichever claimed loadStartedRef first would otherwise win by
    // timing. A handoff is strictly newer than anything the pointer names (the
    // home page never asks any more, MEM-03: opening a file overwrites nothing,
    // the previous file keeps its work on its own recents entry).
    beforeRestore: async () => {
      const handoff = await peekHandoff(tool);
      if (!handoff) reportHandoffEmpty(tool);
      if (!handoff || loadStartedRef.current) {
        clearHandoffPending(tool);
        releaseHandoffPending();
        return false;
      }
      // The record stays until the PDF is in recents: a reload before that re-opens it.
      await settleHandoff(tool, handoff);
      if (loadStartedRef.current) {
        releaseHandoffPending();
        return false;
      }
      loadStartedRef.current = true;
      cancelReleaseRef.current = releaseHandoffPendingWhenLoaded();
      markHandoffArrival(handoff.from);
      loadPdf(fileFrom(handoff), handoff.fileBytes as ArrayBuffer, { elements: [], actionHistory: [] }, true);
      return true;
    },
    onRestore: (record: object, source: 'restore' | 'recent') => {
      // A manual pick wins even when its ArrayBuffer or PDF load is still in flight.
      if (loadStartedRef.current) return;
      // PDK-195: work from a newer version is neither read nor cleared: the file opens fresh, and says so.
      const stored = record as HandoffRecord & { schemaVersion?: unknown };
      if (isFromNewerVersion(stored, DRAFT_SCHEMA_VERSION)) {
        loadStartedRef.current = true;
        markArrival(source);
        const opened = fileFrom(stored);
        loadPdf(opened, stored.fileBytes as ArrayBuffer, { elements: [], actionHistory: [], saved: true }, false);
        return opened;
      }
      const migrated = migrateDraftRecord(record);
      const validated = validateDraftRecord(migrated, isElement);
      const schema = typeof stored.schemaVersion === 'number' ? stored.schemaVersion : 'none';
      if (!validated) {
        const raw = stored as { fileBytes?: ArrayBuffer; elements?: unknown };
        reportError('pdf_tool_run', new SavedWorkRejected(editorName(tool), {
          bytes: raw.fileBytes?.byteLength ?? 'unknown', check: draftRecordProblem(migrated) ?? 'unknown', schema,
          marks: Array.isArray(raw.elements) ? raw.elements.length : 0,
        }), 'restore_draft_rejected');
        // `loadDraft` found an entry, but this editor cannot safely render its
        // work. Merely removing the live first-paint marker would make this
        // visit recover, then let the same current-entry pointer re-arm the
        // marker on every later navigation. Remove only this tool's malformed
        // work (the source PDF and any other tool's work remain in recents).
        clearDraftHintAttribute();
        // oxlint-disable-next-line landmines/no-silent-catch -- best-effort cleanup of malformed draft work
        void deleteDraft(tool, undefined, { version: DRAFT_SCHEMA_VERSION }).catch(() => {});
        return;
      }
      if (validated.dropped) {
        reportError('pdf_tool_run', new SavedMarksDropped(editorName(tool), validated.dropped, validated.fileBytes.byteLength, schema), 'restore_draft_dropped');
      }
      loadStartedRef.current = true;
      // DEBT-58: marked here, past the bail above, so a restore that loses to a pick never relabels it.
      markArrival(source);
      loadPdf(
        fileFrom(validated),
        validated.fileBytes,
        {
          elements: validated.elements,
          actionHistory: validated.extra?.actionHistory || [],
          carried: validated.extra?.carried,
          details: validated.extra?.details ?? {},
          skipped: validated.extra?.skipped ?? [],
          pageTurns: validated.extra?.pageTurns,
          readBack: validated.extra?.readBack,
          saved: true,
        },
        true,
      );
    },
  });
}
