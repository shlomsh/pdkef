import { useEffect, useRef, useState } from 'preact/hooks';
import { useModalDialog } from './useModalDialog.ts';
import dialogStyles from './Dialog.module.css';
import styles from './PagePreviewDialog.module.css';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { EyeIcon, HiddenMark } from './HiddenEye.tsx';
import { thumbnailFailure } from './pageGrid/thumbnailFailure.ts';
import { toolJobName } from './toolJobName.ts';
import type { DrawPage, GridSource } from './pageGrid/useThumbnailSources.ts';

export interface PreviewTarget {
  source: Pick<GridSource, 'id' | 'file' | 'pageCount'>;
  pageIndex: number;
  rotation: number;
  /** The finished heading, e.g. "Page 2 of 5". Each tool builds its own. */
  title: string;
  /** Previous/Next disable at the ends of the raw page list. */
  atStart: boolean;
  atEnd: boolean;
}

export interface PreviewActions {
  hidden: boolean;
  onRotate: (delta: 90 | -90) => void;
  onToggleHidden: () => void;
  labels: {
    rotateLeft: string;
    rotateRight: string;
    hide: string;
    show: string;
    hideAria: string;
    showAria: string;
    /** Read by screen readers in the title while the page is hidden. */
    hiddenState: string;
  };
}

export interface PreviewMessages {
  close: string;
  previous: string;
  next: string;
  loading?: string;
  /** Shown in place of the page when it cannot be drawn. */
  failed: string;
}

export interface PagePreviewDialogProps {
  /** Names the preview's errors. */
  tool?: string;
  target: PreviewTarget | null;
  /** The grid's own renderer, so the page comes from the document the grid has open. Must be stable. */
  drawPage: DrawPage;
  onClose: () => void;
  onStep: (delta: 1 | -1) => void;
  actions?: PreviewActions;
  messages: PreviewMessages;
}

/* MERGE-08: tap a page in the strip to see it large. `showModal()` puts the
   dialog in the top layer (project_fullscreen_dialog_top_layer: a plain
   `<dialog open>` is invisible under real fullscreen). Loaded through a
   dynamic import() from the strip, so the eager graph does not carry it. */
// Shlomi's follow-up (2026-09-13): the dialog now grows with the viewport
// (up to about 92vw by 92vh - PageGrid.module.css `.preview-dialog`), so a
// flat 900px raster upscaled visibly on a wide screen. PREVIEW_WIDTH is a
// ceiling, not the request itself: the real request below is the STAGE's
// own measured width times devicePixelRatio, so a small viewport still asks
// for a small render. Capped well above any real stage width so one
// oversized render never balloons decode time or memory.
export const PREVIEW_WIDTH = 2400;

function ActionsRow({ actions }: { actions: PreviewActions }) {
  return (
    <div class={styles['preview-actions']}>
      <div class={styles['preview-actions-group']} dir="ltr">
        <button type="button" class={styles['preview-action']} onClick={() => actions.onRotate(-90)}>
          <svg width="22" height="22" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 8a5 5 0 1 0 1.5-3.6" />
            <path d="M3 2v3h3" />
          </svg>
          {actions.labels.rotateLeft}
        </button>
        <button type="button" class={styles['preview-action']} onClick={() => actions.onRotate(90)}>
          <svg width="22" height="22" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M13 8a5 5 0 1 1-1.5-3.6" />
            <path d="M13 2v3h-3" />
          </svg>
          {actions.labels.rotateRight}
        </button>
      </div>
      <button
        type="button"
        class={styles['preview-action']}
        aria-pressed={actions.hidden}
        aria-label={actions.hidden ? actions.labels.showAria : actions.labels.hideAria}
        onClick={actions.onToggleHidden}
      >
        <EyeIcon open={actions.hidden} size={22} />
        {actions.hidden ? actions.labels.show : actions.labels.hide}
      </button>
    </div>
  );
}

export default function PagePreviewDialog({ tool = 'merge', target, drawPage, onClose, onStep, actions, messages: t }: PagePreviewDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  // Shlomi (2026-09-13): stepping used to blank the image, so the body fell
  // to its minimum height and grew back when the next page arrived - a
  // visible resize on every step. The last page now stays up (dimmed, via
  // `stale`) until its replacement has rendered, and the stage itself has a
  // fixed height (PagePreviewDialog.module.css `.preview-stage`), so nothing moves.
  const [stale, setStale] = useState(false);
  const [failed, setFailed] = useState(false);

  // Escape, and Back on Android, come as one cancel request and close through the grid's own state. Left to the browser,
  // the dialog shuts a frame before the grid hears of it, and a page opened in between was lost (PDK-215).
  useModalDialog(dialogRef, !!target, onClose, { escape: 'cancel' });

  useEffect(() => {
    setFailed(false);
    if (!target) {
      setDataUrl(null);
      setStale(false);
      return undefined;
    }
    setStale(true);
    const controller = new AbortController();
    const stageEl = stageRef.current;
    const stageWidth = stageEl && stageEl.clientWidth > 0
      ? stageEl.clientWidth
      : (typeof window !== 'undefined' ? window.innerWidth : PREVIEW_WIDTH);
    const dpr = typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1;
    const width = Math.min(PREVIEW_WIDTH, Math.round(stageWidth * dpr));
    drawPage(target.source, target.pageIndex, { width, type: 'image/jpeg', quality: 0.85, signal: controller.signal }).then(
      (url) => {
        if (controller.signal.aborted) return;
        setDataUrl(url);
        setStale(false);
      },
      (err) => {
        if (controller.signal.aborted) return; // expected: the person stepped on or closed, and no one is waiting for this page
        reportError('pdf_render', thumbnailFailure(`${toolJobName(tool)}DrawPreview`, err, target.source, target.pageIndex), 'render_preview_page');
        // The page still up is another page: it goes, so the message never sits beside the wrong one.
        setDataUrl(null);
        setStale(false);
        setFailed(true);
      },
    );
    return () => controller.abort();
  }, [target?.source.file, target?.pageIndex, drawPage]);

  useEffect(() => {
    if (!target) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') onStep(1);
      else if (event.key === 'ArrowLeft') onStep(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onStep]);

  return (
    <dialog
      ref={dialogRef}
      class={`${dialogStyles.dialog} ${styles['preview-dialog']}`}
      onClose={(event) => { if (target && !event.currentTarget.open) onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      aria-labelledby="page-preview-title"
    >
      <div class={dialogStyles.header}>
        <h3 id="page-preview-title">
          {target ? target.title : ''}
          {target && actions?.hidden && <span class="sr-only">{actions.labels.hiddenState}</span>}
        </h3>
        <button type="button" class={dialogStyles.close} onClick={onClose} aria-label={t.close}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>
      {/* Shlomi (2026-09-13): a gallery, not a form. Previous and Next are
          chevrons on the stage's two sides, and the stage itself is split
          into thirds: the left third steps back, the right third steps
          forward, the middle third is inert. Visual left is always
          "previous" (the way ArrowLeft already behaves), in Hebrew too. The
          zones are pointer-only affordances; keyboard users have the arrow
          keys and the two labelled buttons. */}
      <div ref={stageRef} class={styles['preview-stage']} data-rotation={target?.rotation || undefined} data-stale={stale || undefined} data-skipped={actions?.hidden ? true : undefined}>
        {dataUrl ? (
          <img class={styles['preview-image']} src={dataUrl} alt="" />
        ) : failed ? (
          <p class={styles['preview-loading']} role="alert">{t.failed}</p>
        ) : (
          <p class={styles['preview-loading']}>{(t.loading ?? '')}</p>
        )}
        {actions?.hidden && !failed && <HiddenMark className={styles['preview-hidden-mark']} size={64} />}
        <div
          class={`${styles['preview-zone']} ${styles['preview-zone-prev']}`}
          aria-hidden="true"
          onClick={() => { if (target && !target.atStart) onStep(-1); }}
        />
        <div
          class={`${styles['preview-zone']} ${styles['preview-zone-next']}`}
          aria-hidden="true"
          onClick={() => { if (target && !target.atEnd) onStep(1); }}
        />
        <button
          type="button"
          class={`${styles['preview-chevron']} ${styles['preview-chevron-prev']}`}
          onClick={() => onStep(-1)}
          disabled={!target || target.atStart}
          aria-label={t.previous}
          title={t.previous}
        >
          <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M10 3L5 8l5 5" />
          </svg>
        </button>
        <button
          type="button"
          class={`${styles['preview-chevron']} ${styles['preview-chevron-next']}`}
          onClick={() => onStep(1)}
          disabled={!target || target.atEnd}
          aria-label={t.next}
          title={t.next}
        >
          <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M6 3l5 5-5 5" />
          </svg>
        </button>
      </div>
      {target && actions && <ActionsRow actions={actions} />}
    </dialog>
  );
}
