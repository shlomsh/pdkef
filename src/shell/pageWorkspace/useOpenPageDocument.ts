/**
 * The one open path for the page-grid tools (Split, Edit Pages, PDF to Image; ARCH-37).
 *
 * A pick reads the bytes, asks whether the file is protected (a protected PDF is a
 * precondition, not a failure: it lands in `needsUnlock` for src/shell/NeedsUnlock.tsx),
 * loads it through the tool's loader and tells the island the page count. A pick replaced
 * by a newer one is dropped wherever it is in that chain, so the older one resolving last
 * never wins. The island keeps what is its own (history, option state) in `onPick` and
 * `onLoaded`; both run from the latest render, so they may close over fresh state.
 */
import { useCallback, useRef, useState } from 'preact/hooks';
import { useLatestRun } from '#lib/hooks/useLatestRun.ts';
import { readPickedFile } from '#lib/files/readPickedFile.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { useStallWatch } from '#lib/hooks/useStallWatch.ts';
import type { AnalyticsTool } from '#lib/telemetry/usageEventSchema.ts';
import { toolJobName } from '../toolJobName.ts';
import { probeEncryption } from '#lib/pdf/pdfEncryption.ts';
import { loadPdfWithPages } from '#lib/pdf/loadPdfPages.ts';
import { isOfflineEngineFailure } from '#lib/pdf/offlineEngineFailure.ts';
import { handOffChunkFailure } from '#lib/app/chunkFailureHandoff.ts';
import { reportError, type ReportArea } from '#lib/telemetry/errorReport.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import type { NeedsUnlockKind } from '../NeedsUnlock.tsx';

/** An open still on "Loading" after half a minute. */
class PageDocumentOpenStalled extends DocumentError {
  declare readonly limitMs: number;

  constructor(tool: string, bytes: number) {
    super('PageDocumentOpenStalled', 'opening the picked file is taking longer than expected', { bytes, pages: 'unknown', tool }, { limitMs: 30_000 });
  }
}

/** A file that opened with no page at all: there is nothing to show or build. */
class PageDocumentHasNoPages extends DocumentError {
  constructor(tool: string, bytes: number) {
    super(`${tool}OpenNoPages`, 'the file opened with no pages', { bytes, pages: 'unknown' });
  }
}

export interface LoadedPageDocument {
  pageCount: number;
  /** A repaired copy the grid and the export must read instead of the picked file. */
  workingFile?: File;
}

/** How a tool reads the page count of a PDF it has accepted, and the area its failures report under. */
export interface PageDocumentLoader {
  area: ReportArea;
  run: (bytes: ArrayBuffer, file: File) => Promise<LoadedPageDocument>;
}

/** pdf-lib read with the page-tree repair: Split and Edit Pages, which export with pdf-lib. */
export const repairedPdfLoader: PageDocumentLoader = {
  area: 'pdf_tool_run',
  async run(bytes, file) {
    const loaded = await loadPdfWithPages(bytes);
    return {
      pageCount: loaded.pageCount,
      workingFile: loaded.repaired
        ? new File([loaded.bytes as BlobPart], file.name, { type: 'application/pdf', lastModified: file.lastModified })
        : undefined,
    };
  },
};

/** pdf.js alone, loaded on the first pick: PDF to Image renders and never writes with pdf-lib. */
export const thumbnailPdfLoader: PageDocumentLoader = {
  area: 'pdf_render',
  async run(bytes, file) {
    const { openThumbnailSource } = await import('#lib/pdf/thumbnails.js');
    const source = await openThumbnailSource(file, async () => bytes);
    try {
      return { pageCount: source.pageCount };
    } finally {
      // expected: an abandoned document failing to release is nothing the person can act on
      await source.destroy().catch(() => {});
    }
  },
};

export interface OpenPageDocumentOptions {
  /** Names this tool's errors. */
  tool: AnalyticsTool;
  loader: PageDocumentLoader;
  /** Which kinds of protection stop the tool: PDF to Image renders an owner-restricted file as it is. */
  unlockKinds: readonly NeedsUnlockKind[];
  /** `loaded` is a template with {name} and {count}; `restricted` is only read when `unlockKinds` names it. */
  messages: { needsPassword: string; restricted?: string; loaded: string; loadFailed: string; offlineNotReady?: string };
  /** Read at the catch (MEM-44); a test supplies it. */
  isOnline?: () => boolean;
  /** PDK-134: where a stale-build chunk failure is announced; undefined is the window. A test supplies it. */
  chunkFailureTarget?: EventTarget;
  announce: (text: string) => void;
  /** Synchronous, before any await: reset the island's own state for a new document. */
  onPick: (file: File) => void;
  onLoaded: (loaded: { pageCount: number; file: File }) => void;
}

export type OpenLoadStatus = 'idle' | 'loading-file' | 'error';
/** MEM-44: why a load failed, when the card should say something other than its usual body. */
type OpenLoadFailure = 'offline-not-ready' | null;
export interface NeedsUnlockState { kind: NeedsUnlockKind; bytes: ArrayBuffer }

export interface OpenPageDocument {
  file: File | null;
  /** The picked file, or its repaired copy once the load has finished. */
  workingFile: File | null;
  pageCount: number;
  /** Bumped on every pick: the prepared key's file identity, since two PDFs can share a name, size and date. */
  loadId: number;
  loadStatus: OpenLoadStatus;
  loadFailure: OpenLoadFailure;
  needsUnlock: NeedsUnlockState | null;
  open: (file: File) => Promise<void>;
}

export function useOpenPageDocument(options: OpenPageDocumentOptions): OpenPageDocument {
  const [file, setFile] = useState<File | null>(null);
  const [workingFile, setWorkingFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [loadId, setLoadId] = useState(0);
  const [loadStatus, setLoadStatus] = useState<OpenLoadStatus>('idle');
  const [loadFailure, setLoadFailure] = useState<OpenLoadFailure>(null);
  const [needsUnlock, setNeedsUnlock] = useState<NeedsUnlockState | null>(null);
  // A load that finishes after a newer pick is stale: begin() supersedes the earlier run.
  const run = useLatestRun();
  const pickedBefore = useRef(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  // Where the current open is, for the stall report.
  const opening = useRef<{ tool: string; bytes: number; stage: 'read' | 'check' | 'parse' }>({ tool: '', bytes: 0, stage: 'read' });
  const stall = useStallWatch('pdf_tool_run', 'stall_open_document', () => new PageDocumentOpenStalled(opening.current.tool, opening.current.bytes), () => ({ stage: opening.current.stage }));

  const open = useCallback(async (selected: File) => {
    const { tool, loader, unlockKinds, messages, announce, onPick, onLoaded } = optionsRef.current;
    const name = toolJobName(tool);
    const ticket = run.begin();
    recordAction(pickedBefore.current ? 'replace_file' : 'add_files');
    pickedBefore.current = true;
    setFile(selected);
    setWorkingFile(selected);
    setLoadId((n) => n + 1);
    setLoadStatus('loading-file');
    setLoadFailure(null);
    setNeedsUnlock(null);
    setPageCount(0);
    onPick(selected);
    opening.current = { tool: name, bytes: selected.size, stage: 'read' };
    const release = stall.arm();

    try {
      const bytes = await readPickedFile(selected, name);
      opening.current.stage = 'check';
      let protection = 'open';
      try {
        protection = await probeEncryption(bytes);
      } catch (err) {
        // The probe itself failing says nothing about the file; load as today.
        reportError('pdf_tool_run', documentFailed(`${name}CheckEncryption`, err, { bytes: selected.size, pages: 'unknown' }), 'check_encryption');
      }
      if (!ticket.isCurrent()) return;
      if (protection === 'needs-password' || protection === 'owner-restricted') {
        if (unlockKinds.includes(protection)) {
          setNeedsUnlock({ kind: protection, bytes });
          setLoadStatus('idle');
          announce(protection === 'needs-password' ? messages.needsPassword : messages.restricted ?? messages.needsPassword);
          ticket.settle();
          return;
        }
      }
      opening.current.stage = 'parse';
      const loaded = await loader.run(bytes, selected);
      if (!ticket.isCurrent()) return;
      if (loaded.pageCount === 0) throw new PageDocumentHasNoPages(name, selected.size);
      setWorkingFile(loaded.workingFile ?? selected);
      setPageCount(loaded.pageCount);
      setLoadStatus('idle');
      onLoaded({ pageCount: loaded.pageCount, file: selected });
      announce(formatMessage(messages.loaded, { name: selected.name, count: loaded.pageCount }));
      ticket.settle();
    } catch (err) {
      const online = (optionsRef.current.isOnline ?? (() => navigator.onLine))();
      // PDK-134: a stale-build chunk failure the reload path took means the page is reloading: show nothing.
      // Only the current pick may ask: a superseded one would reload over the newer file.
      if (ticket.isCurrent() && handOffChunkFailure(err, { online, target: optionsRef.current.chunkFailureTarget, onlyThisFileOpen: true })) {
        setFile(null);
        setWorkingFile(null);
        setPageCount(0);
        setLoadStatus('idle');
        setLoadFailure(null);
        setNeedsUnlock(null);
        ticket.settle();
        return;
      }
      const offline = isOfflineEngineFailure(err, online);
      // MEM-44: not a bug and not a bad file, so nothing is reported.
      if (!offline) {
        reportError(loader.area, documentFailed(`${name}Open`, err, { bytes: selected.size, pages: 'unknown', stage: opening.current.stage }), 'load_document');
        console.error(err);
      }
      if (!ticket.isCurrent()) return;
      setLoadStatus('error');
      setLoadFailure(offline && messages.offlineNotReady ? 'offline-not-ready' : null);
      announce(offline && messages.offlineNotReady ? messages.offlineNotReady : messages.loadFailed);
      ticket.settle();
    } finally {
      release();
    }
  }, [run, stall]);

  return { file, workingFile, pageCount, loadId, loadStatus, loadFailure, needsUnlock, open };
}
