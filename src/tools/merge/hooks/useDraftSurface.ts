import { useEffect, useRef, useState } from 'preact/hooks';
import type { Dispatch } from 'preact/hooks';
import type { ComponentType } from 'preact';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { codeFailed } from '#lib/telemetry/failed.ts';
import { isReloadPending, whenReloadCalledOff } from '#lib/appUpdate/updateHolds.ts';
import { handOffChunkFailure } from '#lib/app/chunkFailureHandoff.ts';
import { carryOnReload } from '#lib/handoff/carryOnReload.ts';
import type { PageGridProps } from '#shell/pageGrid/PageGrid.tsx';
import type { MergeDraftPersistenceProps } from '../components/MergeDraftPersistence.tsx';
import type { MergeAction, MergeStatus } from '../state/mergeState.ts';

interface SettleOptions {
  hasFiles: boolean;
  status: MergeStatus;
  workspaceReady: boolean;
  /** Set by a draft restore; consumed once the restored grid is in the document. */
  restoreScrollPendingRef: { current: boolean };
}

const MAX_SAVER_RETRIES = 3;
const importDraftPersistenceModule = () => import('../components/MergeDraftPersistence.tsx');

export interface LazySurfaceOptions {
  isOnline?: () => boolean;
  chunkFailureTarget?: EventTarget;
  /** The open files; a failed draft-saver import is tried again whenever the list changes, and they are carried while no saver is mounted. */
  entries?: readonly { id: number | string; file: File }[];
  /** Tests only: the draft saver's loader. */
  importDraftPersistence?: () => Promise<{ default: ComponentType<MergeDraftPersistenceProps> }>;
}

/**
 * MERGE-08 / MERGE-13: the grid and the draft hook arrive through dynamic
 * import(), so the eager graph check-page-weight.js measures for /merge/ does
 * not grow with them.
 *
 * PDK-158: a failed draft-saver import is a chunk failure like any other. A reload already pending
 * needs nothing from us; otherwise the page's reload path is asked first; only when it declines is
 * saving off (the view says so) and the import tried again on each change of the file list, three times.
 */
export function useLazySurfaces(hasFiles: boolean, dispatch: Dispatch<MergeAction>, options: LazySurfaceOptions = {}) {
  const { isOnline = () => navigator.onLine !== false, chunkFailureTarget, entries = [], importDraftPersistence = importDraftPersistenceModule } = options;
  // The list itself (who is in it, in what order), not a page count arriving.
  const listKey = entries.map((e) => e.id).join(',');
  const [PageGrid, setPageGrid] = useState<ComponentType<PageGridProps> | null>(null);
  const [DraftPersistence, setDraftPersistence] = useState<ComponentType<MergeDraftPersistenceProps> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retries = useRef(0);
  const failedAt = useRef<string | null>(null);
  const latest = useRef({ hasFiles, isOnline, chunkFailureTarget, importDraftPersistence, listKey });
  latest.current = { hasFiles, isOnline, chunkFailureTarget, importDraftPersistence, listKey };

  useEffect(() => {
    let cancelled = false;
    let stopWaiting = () => {};
    latest.current.importDraftPersistence()
      .then((module) => {
        if (cancelled) return;
        failedAt.current = null;
        setDraftPersistence(() => module.default);
        dispatch({ type: 'DRAFT_MODULE_LOADED' });
      })
      .catch((err) => {
        // expected: reported in fail(), or left to the reload path that took it (and fail() if that is called off)
        if (cancelled) return;
        const fail = () => {
          if (cancelled) return;
          reportError('chunk_load', codeFailed('MergeDraftSaverLoad', err, { asset: 'chunk' }), 'import_draft_persistence');
          failedAt.current = latest.current.listKey;
          dispatch({ type: 'DRAFT_MODULE_FAILED' });
        };
        const { hasFiles: open, isOnline: online, chunkFailureTarget: target } = latest.current;
        // The page is reloading onto a build that has the chunk; if that is called off, saving is off as below.
        if (isReloadPending() || handOffChunkFailure(err, { online: online(), target, onlyThisFileOpen: !open })) stopWaiting = whenReloadCalledOff(fail);
        else fail();
      });
    return () => { cancelled = true; stopWaiting(); };
  }, [dispatch, attempt]);

  // While no saver is mounted nothing else keeps the open files across a reload (a failed chunk, an update), so carry them.
  useEffect(() => (entries.length > 0 && !DraftPersistence ? carryOnReload('merge', entries.map((e) => e.file)) : undefined), [listKey, DraftPersistence]);

  // A failed saver gets another go when the person next changes the list.
  useEffect(() => {
    if (failedAt.current === null || failedAt.current === listKey || retries.current >= MAX_SAVER_RETRIES) return;
    retries.current += 1;
    failedAt.current = null;
    setAttempt((n) => n + 1);
  }, [listKey]);

  useEffect(() => {
    if (!hasFiles || PageGrid) return;
    let cancelled = false;
    import('#shell/pageGrid/PageGrid.tsx')
      .then((module) => { if (!cancelled) setPageGrid(() => module.default); })
      .catch((err) => { reportError('chunk_load', codeFailed('MergePageGridLoad', err, { asset: 'chunk' }), 'import_page_strip'); });
    return () => { cancelled = true; };
  }, [hasFiles, PageGrid]);

  return { PageGrid, DraftPersistence };
}

/**
 * The page-level effects that depend on a restore having settled: the
 * pre-paint markers and the scroll offset.
 */
export function useRestoreSettling({ hasFiles, status, workspaceReady, restoreScrollPendingRef }: SettleOptions) {
  // ToolPageLayout's pre-paint script sets `html[data-draft-hint]` when a
  // draft exists, and Dropzone.module.css hides the empty-state dropzone under
  // it until hydration commits its real state. Sign never shows an empty state
  // after a restore (Replace loads another file), so its hook only clears the
  // attribute when nothing was restored; Merge does show one again, after
  // Clear all or Start again, so the attribute goes as soon as the check has
  // settled either way. Without this the card came back blank after Clear all.
  useEffect(() => {
    if (status === 'checking-draft') return;
    document.documentElement.removeAttribute('data-draft-hint');
    // A Merge restore holds the temporary shell and static content below it
    // invisible until PageGrid has mounted the real grid. Do not clear its
    // pre-paint marker as soon as IndexedDB returns: the restored files still
    // need to make it through inspection and this dynamically-loaded surface.
    // A missing/stale draft has no files, so it is released immediately.
    if (!hasFiles || workspaceReady) document.documentElement.removeAttribute('data-merge-restore');
  }, [status, hasFiles, workspaceReady]);

  // WebKit intermittently ignores history.scrollRestoration during a reload.
  // Wait until the asynchronously restored grid is really in the document,
  // then reset the stale offset once for that restore. The second pass lands
  // after the restore marker above reveals the completed workspace.
  useEffect(() => {
    if (!workspaceReady || !restoreScrollPendingRef.current) return undefined;
    restoreScrollPendingRef.current = false;
    window.scrollTo(0, 0);
    const frame = requestAnimationFrame(() => window.scrollTo(0, 0));
    return () => cancelAnimationFrame(frame);
  }, [workspaceReady]);

  // A reload with files loaded (the draft brings them back) would put the
  // page back at its old offset, measured against a layout the restore then
  // grows by a whole document; the browser keeps retrying that offset as the
  // page grows. Measured at 375px it landed below the grid, where nothing was
  // near enough to render, and the merge looked like it had no thumbnails.
  // Set the mode while files are on the page, ahead of any reload. WebKit
  // does not apply it reliably, so a restored workspace also resets the
  // stale offset once its async grid has mounted (the effect above).
  useEffect(() => {
    if (typeof history === 'undefined' || !('scrollRestoration' in history)) return;
    history.scrollRestoration = hasFiles ? 'manual' : 'auto';
  }, [hasFiles]);
}
