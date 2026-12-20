import { getPdfjs } from '../adapters/pdf/pdfjsLoader.js';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { classifyPdfOpen } from '#lib/pdf/pdfEncryption.ts';
import { isOfflineEngineFailure } from '#lib/pdf/offlineEngineFailure.ts';
import { handOffChunkFailure } from '#lib/app/chunkFailureHandoff.ts';
import { recordStep } from '#lib/telemetry/stepDiary.ts';
import { watchOpen } from './openFacts.ts';
import { visibleTimeout } from '#lib/telemetry/watchdog.ts';
import { PdfOpenTimedOut } from '#lib/pdf/pdfErrors.ts';
import { openFailed } from '#lib/pdf/fileFailed.ts';

/** How long an editor open may take before it is called hung (PDK-140). */
const OPEN_LIMIT_MS = 20_000;

type LoadStatus = 'loading' | 'editing' | 'error';

/**
 * LOC-16: loadPdf.ts is shared by Sign and Redact, each with its own
 * catalogue, so this takes its own small, locally-typed message overrides
 * rather than either whole catalogue - every field defaults to the exact
 * English string this module always rendered. PdfSignTool.tsx sources its overrides from SignMessages's
 * `pdfLoad*`/`pdfRestoredTemplate`/`pdfLoadedTemplate` keys, Redact from
 * RedactMessages's (tools/redact/lib/sessionMessages.ts).
 */
export interface PdfLoadMessages {
  timeout?: string;
  /** A reopened file that timed out: its saved work is kept, so the message says so (PDK-140). */
  timeoutRestored?: string;
  loadFailed?: string;
  restoredTemplate?: string;
  loadedTemplate?: string;
  /** MEM-44: the PDF engine could not be fetched and there is no connection; the file is fine. */
  offlineNotReady?: string;
}

const englishPdfLoadMessages: Required<PdfLoadMessages> = {
  timeout: 'This PDF is taking too long to load - it may be corrupted. Please try a different file.',
  timeoutRestored: 'This PDF is taking too long to open. Your work on it is saved, so you can reload the page to try again.',
  loadFailed: 'Failed to load PDF file.',
  restoredTemplate: 'Restored your last draft of "{name}".',
  loadedTemplate: 'Loaded PDF "{name}" with {pages} pages.',
  offlineNotReady: "You're offline, and this tool hadn't finished getting ready to work offline. Connect once more, then open the file again.",
};

function formatPdfLoadMessage(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key) => (key in params ? String(params[key]) : match));
}

interface PdfLoadOptions {
  file: File;
  bytes: ArrayBuffer;
  restored?: boolean;
  loadIdRef: { current: number };
  /** The active loader owns both pdf.js handles until it is replaced or unmounted. */
  loadControllerRef: { current: PdfLoadController | null };
  initialize: () => void;
  onDocument: (document: PDFDocumentProxy, isCurrent: () => boolean) => Promise<void> | void;
  clearDraft: () => Promise<void> | void;
  /**
   * RED-56: where a document already handed to `onDocument` goes when its load is cancelled. The
   * tool's `pdfDocument` prop may still be rendering it, so a tool that passes this (see
   * `useDocumentRetirement`) destroys it after the prop has swapped; without it, cancel destroys
   * immediately. A document never handed over has no reader and is always destroyed at once.
   */
  retireDocument?: (document: PDFDocumentProxy, release: () => void) => void;
  setStatus: (status: LoadStatus) => void;
  setAnnouncement: (message: string) => void;
  messages?: PdfLoadMessages;
  /**
   * A protected PDF (needs a password, or opens but carries an owner password) is not a failed load:
   * a tool that passes this gets the kind and nothing else happens - no `fail`, no draft cleared, no
   * report, no `onDocument`. A tool that passes none (Sign) loads exactly as before.
   */
  onNeedsUnlock?: (kind: 'needs-password' | 'owner-restricted') => void;
  /**
   * MEM-44: why the load failed, where the card needs more than the status. Null when a load starts;
   * 'offline-not-ready' when the engine could not be fetched offline (the file is fine).
   */
  setLoadFailure?: (failure: 'offline-not-ready' | null) => void;
  /** Read at the catch; a test supplies it. */
  isOnline?: () => boolean;
  /** PDK-134: where a stale-build chunk failure is announced; defaults to `window`. A test supplies it. */
  chunkFailureTarget?: EventTarget;
}

export interface PdfLoadController {
  cancel: () => void;
}

function disposePdfHandle(handle: unknown) {
  if (!handle || typeof handle !== 'object') return;
  const destroy = Reflect.get(handle, 'destroy');
  if (typeof destroy !== 'function') return;
  // pdf.js rejects the loading/render promise when cancelled. That rejection is
  // expected here, and must not become an unhandled rejection while a newer
  // document is loading.
  // oxlint-disable-next-line landmines/no-silent-catch -- a rejection from destroying a handle that was cancelled is expected
  void Promise.resolve(destroy.call(handle)).catch(() => {});
}

/**
 * Loads a source PDF for either editor with one race guard and timeout policy.
 * Tool-specific state is deliberately supplied as callbacks: Sign owns page-size
 * loading and its reducer, while Redact owns its simpler page state.
 */
export async function loadPdf({
  file,
  bytes,
  restored = false,
  loadIdRef,
  loadControllerRef,
  initialize,
  onDocument,
  clearDraft,
  setStatus,
  setAnnouncement,
  messages,
  onNeedsUnlock,
  retireDocument,
  setLoadFailure,
  isOnline = () => navigator.onLine,
  chunkFailureTarget,
}: PdfLoadOptions) {
  const t: Required<PdfLoadMessages> = { ...englishPdfLoadMessages, ...messages };
  // A replacement is an ownership transfer: make the old load unable to write
  // state before beginning the new one, and release its worker/document work.
  loadControllerRef.current?.cancel();
  const loadId = ++loadIdRef.current;
  let cancelled = false;
  let loadingTask: PDFDocumentLoadingTask | null = null;
  let document: PDFDocumentProxy | null = null;
  let completed = false;
  let published = false;
  const controller: PdfLoadController = {
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      // Destroying the loading task tears down the document's transport as well.
      const release = () => {
        disposePdfHandle(loadingTask);
        disposePdfHandle(document);
      };
      if (published && document && retireDocument) retireDocument(document, release);
      else release();
      if (loadControllerRef.current === controller) {
        loadControllerRef.current = null;
      }
    },
  };
  loadControllerRef.current = controller;
  initialize();
  setLoadFailure?.(null);
  setStatus('loading');

  const isCurrent = () => !cancelled && loadIdRef.current === loadId && loadControllerRef.current === controller;
  const fail = (message: string, { keepWork = false } = {}) => {
    if (!isCurrent()) return;
    if (restored && !keepWork) void clearDraft(); // reason: clearDraft goes through draftStore, which reports its own failure
    setStatus('error');
    setAnnouncement(message);
  };

  // Where the open is waiting, so a timeout can say which stage hung (the person only sees "too long").
  let stage: 'pdfjs_import' | 'parse' | 'permissions' | 'on_document' = 'pdfjs_import';

  const watch = watchOpen(bytes.byteLength, restored); // facts for a timeout report (PDK-144)

  // Counts only visible, awake time: a person on another tab or with a closed laptop is never failed or reported.
  const timeout = visibleTimeout(OPEN_LIMIT_MS, () => {
    if (!isCurrent()) return;
    loadIdRef.current++;
    // The saved work stays: a hang is most likely this browser's copy of pdf.js, not the file (PDK-140).
    setStatus('error');
    setAnnouncement(restored ? t.timeoutRestored : t.timeout);
    // A hung open used to be invisible to us; the stage tells a stuck engine import from a stuck parse.
    const timeoutError = new PdfOpenTimedOut({ purpose: 'editor', limitMs: OPEN_LIMIT_MS, bytes: bytes.byteLength, stage, restored, taskStarted: loadingTask !== null });
    recordStep('open_stall'); // before the report, so it carries this
    reportError('pdf_render', timeoutError, `load_timeout_${stage}`, { open: watch.facts(loadingTask !== null, isOnline()) });
    watch.stop(); // a hung import never reaches the `finally`, so stop listening here too
    // Last, so the error state is already written; cancel only releases the task and document, and
    // the rejection it causes is dropped by the `isCurrent()` guard in the catch below.
    controller.cancel();
  });

  try {
    const lib = await getPdfjs();
    if (!isCurrent()) return;
    loadingTask = lib.getDocument({ data: bytes.slice(0), wasmUrl: PDFJS_WASM_URL });
    // pdf.js calls this once, when the worker has the file's data.
    recordStep('doc_req');
    loadingTask.onProgress = () => { if (isCurrent()) watch.markReceived(); };
    stage = 'parse';
    document = await loadingTask.promise;
    if (!isCurrent()) {
      // A loading task can resolve at the exact moment it is replaced. Its
      // controller was already cancelled, so dispose the newly surfaced
      // document here rather than retaining a worker/document orphan.
      disposePdfHandle(document);
      return;
    }
    recordStep('doc_ok');
    if (onNeedsUnlock) {
      stage = 'permissions';
      const protection = classifyPdfOpen({ opened: true, permissions: await document.getPermissions() });
      if (!isCurrent()) return;
      if (protection === 'owner-restricted') {
        onNeedsUnlock(protection);
        return;
      }
    }
    published = true;
    stage = 'on_document';
    await onDocument(document, isCurrent);
    if (!isCurrent()) return;
    completed = true;
    recordStep('open_ok');
    setStatus('editing');
    setAnnouncement(
      restored
        ? formatPdfLoadMessage(t.restoredTemplate, { name: file.name })
        : formatPdfLoadMessage(t.loadedTemplate, { name: file.name, pages: document.numPages }),
    );
  } catch (error) {
    if (!isCurrent()) return;
    if (onNeedsUnlock && Reflect.get(Object(error), 'name') === 'PasswordException') {
      onNeedsUnlock(classifyPdfOpen({ opened: false, error }) as 'needs-password');
      return;
    }
    // PDK-134: the page is reloading onto the current build, so no error, no report; status stays as it is.
    if (handOffChunkFailure(error, { online: isOnline(), target: chunkFailureTarget })) return;
    // MEM-44: not a bug and not a bad file, so nothing is reported.
    if (isOfflineEngineFailure(error, isOnline())) {
      if (isCurrent()) setLoadFailure?.('offline-not-ready');
      fail(t.offlineNotReady, { keepWork: true }); // the connection failed, not the file (PDK-144)
      return;
    }
    recordStep('doc_err');
    reportError('pdf_render', openFailed(error, { bytes: bytes.byteLength, pages: document?.numPages, stage, restored }), 'load_document');
    console.error(error);
    fail(t.loadFailed);
  } finally {
    timeout.stop();
    watch.stop();
    // The completed, current controller retains its document for the canvas.
    // Every other path (error, timeout, replacement, unmount) releases it.
    if (!completed) controller.cancel();
  }
}
