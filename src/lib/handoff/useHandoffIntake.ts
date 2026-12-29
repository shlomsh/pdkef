import { useEffect, useRef } from 'preact/hooks';
import { loadRecentFile, peekHandoff, readCurrentEntryId } from '../drafts/draftStore.ts';
import { restoresDraftFor } from '../app/toolIds.ts';
import { handoffFitsPage, handoffKindsForPage } from './handoffKinds.ts';
import { consumeRecentOpen, markArrival } from './fileArrival.ts';
import { isHandoffSender } from '../telemetry/usageEventSchema.ts';
import { settleHandoff } from './settleHandoff.ts';
import { clearHandoffPending, releaseHandoffPending, releaseHandoffPendingWhenLoaded } from './handoffPending.ts';
import { reportError } from '../telemetry/errorReport.ts';
import { WorkError } from '../telemetry/diagnosedError.ts';
import { workFailed } from '../telemetry/failed.ts';

/** The page was held for a hand-off and none was there: the file the person sent did not arrive. */
class HandoffArrivedEmpty extends WorkError {
  constructor(tool: string) {
    super('HandoffArrivedEmpty', 'a hand-off was expected and no file arrived', { op: 'read', bytes: 'unknown', tool });
  }
}

/** Reports a page that was held for a file and got none. Call it before the page is released. */
export function reportHandoffEmpty(tool: string): void {
  if (document.documentElement.hasAttribute('data-handoff-pending')) reportError('handoff', new HandoffArrivedEmpty(tool), 'handoff_intake');
}

type HandoffFile = { fileName: string; fileType?: string; fileBytes: ArrayBuffer };
type HandoffRecord = Partial<HandoffFile> & { files?: Partial<HandoffFile>[]; from?: string };

/**
 * Every file a hand-off record carries, in order: one for a single record, all of
 * `files` for a multi record (SITE-42), `[]` for anything invalid.
 * @testSeam
 */
export function filesFromHandoff(record: HandoffRecord | null | undefined): File[] {
  if (!record) return [];
  const entries = Array.isArray(record.files) ? record.files : [record];
  if (entries.length === 0 || !entries.every((e) => e && e.fileBytes)) return [];
  return entries.map(
    (e) => new File([e.fileBytes as ArrayBuffer], e.fileName as string, { type: e.fileType || 'application/pdf' }),
  );
}

/** The files of the entry `tool` points at, when this page takes them; [] when it is gone or does not fit. */
async function recentFiles(tool: string, fits: (record: HandoffRecord) => boolean): Promise<File[]> {
  const entry = await loadRecentFile(readCurrentEntryId(tool)) as HandoffRecord | null;
  return entry && fits(entry) ? filesFromHandoff(entry) : [];
}

/** DEBT-58: say the file about to open came by hand-off; `from` only when the sender is a known tool or page. */
export function markHandoffArrival(from: unknown): void {
  markArrival('handoff', isHandoffSender(from) ? from : undefined);
}

/**
 * MERGE-14: collect a pending hand-off for `tool` on mount and hand the
 * rebuilt File to `onFile`.
 *
 * Sign and Redact already resolve a hand-off through
 * `useEditorDraftPersistence.ts`'s `beforeRestore`, ahead of their own draft
 * restore (a hand-off is a file dropped one navigation ago, so it outranks a
 * saved draft - see that file's comment). Compress and Split have no draft to
 * race against, so mount is enough: nothing else is competing to load a file
 * first.
 *
 * `peekHandoff` reads without deleting; `settleHandoff` stores the PDF in recents and only then
 * deletes the record, so a reload mid-arrival re-opens it (the intake is idempotent). It already
 * returns null when IndexedDB is unavailable, so there is nothing to special-case here for that.
 *
 * `from` is the sending tool, when its record names one (Redact does, so Unlock can lead the person
 * back once the file is open). A receiver that has no use for it ignores the second argument.
 *
 * A multi-file record hands `onFile` its first file; `useHandoffFilesIntake` gets them all.
 *
 * With no hand-off pending, a home-page recent tile that asked for this tool (`consumeRecentOpen`) opens the
 * entry the tool's pointer names, for every tool whose island restores no draft of its own (`restoresDraftFor`).
 * Those islands follow nothing else, so the tile once landed on an empty dropzone (2026-11-29).
 *
 * Runs once per mount (`[tool]` deps only, via the `onFile` ref below) - a
 * result that resolves after unmount is dropped rather than calling a
 * callback whose owner is already gone.
 */
export function useHandoffIntake(tool: string, onFile: (file: File, from?: string) => void): void {
  useHandoffFilesIntake(tool, (files, from) => onFile(files[0], from));
}

/** Like `useHandoffIntake`, but hands over every file of the hand-off (a single record gives `[file]`). */
export function useHandoffFilesIntake(tool: string, onFiles: (files: File[], from?: string) => void): void {
  // Keeping only the latest callback in a ref, rather than in the effect's
  // dependency array, is what lets the effect depend on `[tool]` alone -
  // otherwise a tool that recreates its callback every render (as both
  // PdfCompressTool and PdfSplitTool do, since handleFilesAdded closes over
  // render-scoped state) would re-run this effect, and re-collect from a
  // store that already deleted the record, every render.
  const onFilesRef = useRef(onFiles);
  onFilesRef.current = onFiles;

  useEffect(() => {
    let cancelled = false;
    let cancelRelease = () => {};

    // The pre-paint script held the page back for a hand-off (HERO-02, handoffPending.ts). The
    // storage key and record go once the file is in recents (settleHandoff); the page is released when
    // the tool shows its file, or at once when there is nothing to consume (a stale marker).
    // One key can open two pages (compress: Compress and Compress Image): take only what this page
    // does, and leave the rest for the page it was meant for (handoffKinds.ts).
    const kinds = handoffKindsForPage(tool, location.pathname);
    const fits = (r: HandoffRecord) => handoffFitsPage(r, kinds);
    // A recent tile only moves this tool's pointer and navigates (FileDropzone's openRecent). A tool that restores
    // its own draft follows the pointer and owns the tile's mark (useDraftRestore); for every other tool this is
    // the only code on the page that would open the file, so it does, once, when the tile asked. Read before any
    // await: the mark is one-shot.
    const fromTile = !restoresDraftFor(tool) && consumeRecentOpen(tool);
    const taken = kinds ? peekHandoff(tool, fits) : peekHandoff(tool);
    void taken.then(async (value) => { // reason: peekHandoff and loadRecentFile report their own failures and resolve null
      const record = value as HandoffRecord | null;
      const handed = record ? filesFromHandoff(record) : [];
      if (record && handed.length > 0) await settleHandoff(tool, record);
      else {
        clearHandoffPending(tool);
        // Not for a key two pages share: the record may be waiting for the other one.
        if (!kinds) reportHandoffEmpty(tool);
      }
      // A pending hand-off is a file picked one navigation ago, so it outranks the tile. The tile's entry is
      // already durable, so it has nothing to settle.
      const files = handed.length > 0 || !fromTile ? handed : await recentFiles(tool, fits);
      if (cancelled) {
        // The hook went away before the read settled: nobody is left to show the file, so
        // the held-back page must not stay hidden.
        releaseHandoffPending();
        return;
      }
      if (files.length === 0) {
        releaseHandoffPending();
        return;
      }
      cancelRelease = releaseHandoffPendingWhenLoaded();
      if (handed.length === 0) {
        markArrival('recent');
        onFilesRef.current(files);
        return;
      }
      markHandoffArrival(record?.from);
      onFilesRef.current(files, record?.from);
    }).catch((error: unknown) => {
      releaseHandoffPending();
      reportError('handoff', workFailed('HandoffIntake', error, { op: 'read', bytes: 'unknown', tool }), 'handoff_intake');
    });

    return () => {
      cancelled = true;
      cancelRelease();
    };
  }, [tool]);
}
