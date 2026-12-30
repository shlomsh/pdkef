import type { AnalyticsTool } from '#lib/telemetry/usageEventSchema.ts';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { JSX, RefObject } from 'preact';
import Sortable from 'sortablejs';
import styles from './PageGrid.module.css';
import { cellActionStyles } from './PageCellActions.tsx';
import { usePageLongPress } from './usePageLongPress.ts';
import FileName from '../FileName.tsx';
import { movePlanEntry, outputPageCount, type PlanEntry } from '#lib/pages/pagePlan.ts';
import { type PageGridMessages } from '../shellMessages';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { MIN_CELL, useGridFit } from './useStageFit.ts';
import { usePageAspects } from './usePageAspects.ts';
import { useGridRedraw } from './useGridRedraw.ts';
import { useKeyboardModality } from './useKeyboardModality.ts';
import { useThumbnailSources, type GridSource, type ReadBytes } from './useThumbnailSources.ts';
import { FIT_PATIENCE_MS, fitSettled, type FitItem } from './stageFit.ts';
import { baseCellSize, isPhoneViewport, useRenderNearViewport, useThumbnailQueue } from './useThumbnailQueue.ts';
import { spansTwo } from './cellGeometry.ts';
import { useCellEdges } from './useCellEdges.ts';
import { usePagePreview } from './usePagePreview.ts';
import { usePlanActions } from './usePlanActions.ts';
import PageGridCell from './PageGridCell.tsx';
import PageGridPreview from './PageGridPreview.tsx';

/** A fourth control in a cell's cluster: a link that saves something for that one page. */
export interface CellAction {
  href: string;
  download: string;
  label: string;
  /** The short word in the visible tooltip. */
  tip: string;
  /** Called on click, after the cell is kept out of it; the browser still downloads. */
  onActivate?: () => void;
}

export interface PageGridProps {
  /** Names the grid's errors; Merge, which shares the grid, is the default. */
  tool?: AnalyticsTool;
  sources: GridSource[];
  /** The bytes the tool holds for a file, so the grid never goes back to the disk for one. Must be stable. */
  readBytes?: ReadBytes;
  plan: PlanEntry[];
  /** Commits a plan update, exactly once per gesture (drop, key press, tap).
   * An updater over the current plan, not a value, so two commits in one
   * frame (R then Delete on a key repeat) compose instead of the second
   * overwriting the first. */
  onPlanChange: (update: (current: PlanEntry[]) => PlanEntry[]) => void;
  announce: (message: string) => void;
  messages: PageGridMessages;
  /** The id of the heading that names the document the pages belong to. */
  labelledBy: string;
  /** Whether every file's pages still sit in one contiguous run
   * (mergePlan.isGrouped) - captions render only while this holds; once a
   * page crosses a file boundary the per-page tag dot takes over. */
  grouped: boolean;
  /** Whether the grid names each page's file: captions, cell tags, the colour
   * band and the tag dot. Merge passes true. When false none render, and
   * `grouped` is ignored. */
  labelSources: boolean;
  /** The parent's drag-over listener paints the MERGE-10 insertion line on
   * this element, so it owns the ref. */
  gridRef: RefObject<HTMLUListElement>;
  /** Direction A: how many thumbnails have rendered, for the document
   * heading ("18 pages, 16 rendered") and the Download element's preparing
   * detail. Fired whenever the count changes, not on every render. */
  onRenderedCountChange?: (count: number) => void;
  /** Direction A wave 2 (Shlomi): fired the first time a page cell receives
   * keyboard focus (Tab, not a pointer click), so the parent can show the
   * shortcuts line once, briefly, instead of it sitting in the header
   * permanently. May fire more than once across the mount; the parent is
   * the one that only acts on the first call. */
  onFirstKeyboardFocus?: () => void;
  /** Whether pages can be dragged or moved with the arrow keys. Split and PDF
   * to Image keep source order and pass false: no Sortable, no move keys.
   * Rotate, skip, preview and the tap-to-select behave as before. */
  reorderable?: boolean;
  /** An action for one cell, or null for none (PDF to Image: save this page's image). */
  cellAction?: (entry: PlanEntry) => CellAction | null;
}

/* The grid's own column track width and gap - one pair of values for the
   whole grid, read once per render from the same viewport check every
   per-item cell size already uses. */
function gridMetrics(desktopCell: number | null): { cell: number; gap: number } {
  if (isPhoneViewport()) return { cell: 72, gap: 8 };
  return { cell: desktopCell ?? MIN_CELL, gap: 12 };
}

function isDesktopViewport(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(min-width: 1024px)').matches;
}

/* The grid items useStageFit packs into rows: each page's span, and a row
   break before the first page of a captioned run (grouped, 4 or more pages;
   the same rule the cell markup uses for the caption row). */
function fitItems(plan: PageGridProps['plan'], aspects: Map<string, number>, grouped: boolean): FitItem[] {
  return plan.map((entry, index) => {
    const startsRun = index === 0 || plan[index - 1].fileId !== entry.fileId;
    let runLength = 0;
    if (grouped && startsRun) {
      for (let i = index; i < plan.length && plan[i].fileId === entry.fileId; i += 1) runLength += 1;
    }
    return {
      span: spansTwo(entry.rotation, aspects.get(entry.key)) ? 2 : 1,
      breakBefore: runLength >= 4,
    };
  });
}

/* MERGE-24 (2026-10-24): true once the grid may show (data-fit-settled), at
   every width: a landscape page lays out in one column until its aspect
   arrives, then spans two, which shifted pages 3 and 4 on phone and tablet.
   Settled for good: later changes come from the person's own actions. */
function useFitSettled(known: number, total: number, measured: boolean, probing: boolean): boolean {
  const [settled, setSettled] = useState(false);
  const startedAt = useRef<number | null>(null);
  useEffect(() => {
    if (settled || total <= 0) return undefined;
    if (startedAt.current == null) startedAt.current = Date.now();
    const elapsed = Date.now() - startedAt.current;
    if (fitSettled({ known, total, elapsed, measured, probing })) {
      setSettled(true);
      return undefined;
    }
    const timer = setTimeout(() => setSettled(true), Math.max(0, FIT_PATIENCE_MS - elapsed));
    return () => clearTimeout(timer);
  }, [settled, known, total, measured, probing]);
  return settled;
}

export default function PageGrid({
  tool = 'merge',
  sources: entries,
  readBytes,
  plan,
  onPlanChange,
  announce,
  messages: t,
  labelledBy,
  grouped,
  labelSources,
  gridRef,
  onRenderedCountChange,
  onFirstKeyboardFocus,
  reorderable = true,
  cellAction,
}: PageGridProps) {
  const keyboardActiveRef = useKeyboardModality();
  const { redraw, burst, onAspects } = useGridRedraw();
  const { sources, sourceFor, drawPage } = useThumbnailSources(readBytes);
  const { aspects, reading, forget } = usePageAspects(entries, sourceFor, onAspects);
  const planRef = useRef(plan);
  planRef.current = plan;
  // Without source labels there are no runs to caption or tag.
  const labelled = labelSources && grouped;
  const fitList = fitItems(plan, aspects.current, labelled);
  const { desktopCell, cell: gridCell, gap: gridGap, spans } = useGridFit(gridRef, fitList, gridMetrics);
  const spanSignature = fitList.map((item) => item.span).join('');
  // On desktop, wait for the first fitted cell so a page is never rendered twice.
  const fitPending = desktopCell == null && isDesktopViewport();
  const fitSettledNow = useFitSettled(
    plan.reduce((count, entry) => count + (aspects.current.has(entry.key) ? 1 : 0), 0),
    plan.length,
    // Phone and tablet cells are fixed, so only desktop has a cell to measure.
    desktopCell != null || !isDesktopViewport(),
    reading(),
  );
  const { selectedKey, letGo, pressProps } = usePageLongPress(gridRef);
  const { previewIndex, setPreviewIndex, PreviewDialog, openPreview } = usePagePreview(tool);
  const { thumbnails, enqueue, fileById, rasterWidth } = useThumbnailQueue({
    entries, planRef, gridSources: { sources, sourceFor, forget }, aspects, desktopCell, fitPending, tool, redraw, burst, onRenderedCountChange,
  });
  useRenderNearViewport(gridRef, enqueue, { plan, width: rasterWidth, spanSignature, fitPending });

  // SortableJS owns the DOM during a drag; the plan is committed once in onEnd.
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || !reorderable) return undefined;
    const clearDraggingCursor = () => document.documentElement.removeAttribute('data-page-dragging');
    const sortable = Sortable.create(grid, {
      animation: 220,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      draggable: `.${styles.page}`,
      filter: `.${styles.caption}, .${cellActionStyles.action}`,
      preventOnFilter: false,
      // Native HTML drag owns the OS cursor and changes it back to an arrow
      // once the drag image leaves the source card. The fallback path keeps
      // the gesture in pointer events, so our grabbing cursor remains visible
      // throughout the desktop drag and matches the touch implementation.
      forceFallback: true,
      fallbackTolerance: 4,
      // A swipe pans the page; a press-and-hold picks a page up. Without the
      // delay every vertical scroll on a phone would start a drag instead.
      delay: 150,
      delayOnTouchOnly: true,
      touchStartThreshold: 5,
      ghostClass: styles['is-ghost'],
      chosenClass: styles['is-chosen'],
      dragClass: styles['is-dragging'],
      onStart() {
        document.documentElement.setAttribute('data-page-dragging', '');
        letGo();
      },
      onEnd(evt: Sortable.SortableEvent) {
        clearDraggingCursor();
        if (evt.oldIndex == null || evt.newIndex == null || evt.oldIndex === evt.newIndex) return;
        const { oldIndex, newIndex } = evt;
        onPlanChange((current) => movePlanEntry(current, oldIndex, newIndex));
        recordAction('reorder');
        announce(formatMessage(t.pageMoved, { position: newIndex + 1, total: planRef.current.length }));
      },
    });
    return () => {
      clearDraggingCursor();
      sortable.destroy();
    };
  }, [gridRef, onPlanChange, reorderable, letGo]);

  const { rotate, toggleSkip, onCardKeyDown } = usePlanActions({
    gridRef, plan, planRef, onPlanChange, announce, t, reorderable, openPreview,
  });
  useCellEdges(gridRef);

  // Numbers are output positions: what the page will be in the merged file
  // (and what "Add page numbers" would stamp). A skipped page shows the
  // number it would take, struck, so the pages behind it keep the numbers
  // they will really get.
  const outputTotal = outputPageCount(plan);

  const filePosition = new Map(entries.map((e, i) => [e.id, i + 1]));
  const gridBase = baseCellSize(desktopCell);
  let outputCounter = 0;
  const items: JSX.Element[] = [];
  plan.forEach((entry, index) => {
    const file = fileById(entry.fileId);
    if (!file) return;
    if (!entry.skipped) outputCounter += 1;
    const position = entry.skipped ? outputCounter + 1 : outputCounter;

    // Shlomi's follow-up (2026-09-13), item 1: one continuous grid, no row
    // break at a file boundary. A file's label is a compact TAG (colour
    // square + bidi name) inside the reserved strip at the top of its run's
    // first cell - for a run of 1 to 3 pages ONLY. A run of 4 or more pages
    // instead gets a full-width caption row (the old label: tag, name, page
    // range) placed before it, which is what forces a fresh grid row; the
    // caption case renders NO tag in its own first cell (the caption already
    // said whose pages these are). Either way this only happens while the
    // plan is grouped - ungrouped, both give way to the per-page tag dot
    // (always in the DOM, see PageGridCell).
    const tagIndex = ((filePosition.get(entry.fileId) ?? 1) - 1) % 6;
    let tagForThisCell: { name: string; style: Record<string, string> } | null = null;
    if (labelled && (index === 0 || plan[index - 1].fileId !== entry.fileId)) {
      const runStart = position;
      // Walk the file's own contiguous slice to find its last output
      // position and how many pages (slots, skipped included) the run has.
      let end = runStart;
      let counter = outputCounter - 1;
      let runLength = 0;
      for (let i = index; i < plan.length && plan[i].fileId === entry.fileId; i += 1) {
        runLength += 1;
        if (!plan[i].skipped) counter += 1;
        end = plan[i].skipped ? end : counter;
      }
      const tagStyle = { '--tag-color': `var(--color-tag-${tagIndex + 1})` } as any;
      if (runLength >= 4) {
        items.push(
          <li key={`caption-${entry.fileId}`} class={styles.caption} data-caption-for={entry.fileId}>
            <span class={styles['tag-square']} style={tagStyle} aria-hidden="true" />
            <FileName name={file.file.name} className={styles['caption-name']} />
            <span class={styles['caption-meta']}>
              {formatMessage(t.captionPages, { from: runStart, to: end })}
            </span>
          </li>,
        );
      } else {
        tagForThisCell = { name: file.file.name, style: tagStyle };
      }
    }

    items.push(
      <PageGridCell
        key={entry.key}
        entry={entry}
        index={index}
        position={position}
        outputTotal={outputTotal}
        file={file}
        tagIndex={tagIndex}
        tag={tagForThisCell}
        labelSources={labelSources}
        thumbnail={thumbnails.current.get(entry.key)}
        aspect={aspects.current.get(entry.key)}
        onAspect={(aspect) => {
          if (aspects.current.has(entry.key)) return;
          aspects.current.set(entry.key, aspect);
          redraw(); // at once: the page is already on screen in the wrong shape
        }}
        span={spans[index]}
        gridBase={gridBase}
        selected={selectedKey === entry.key}
        press={pressProps(entry.key, () => openPreview(index))}
        onKeyDown={(event) => onCardKeyDown(event, index, entry.key)}
        onFocus={() => {
          if (keyboardActiveRef.current) onFirstKeyboardFocus?.();
        }}
        rotate={rotate}
        toggleSkip={toggleSkip}
        action={cellAction?.(entry) ?? null}
        messages={t}
      />,
    );
  });

  return (
    <section class={styles.section} aria-labelledby={labelledBy}>
      <p class="sr-only" id="page-grid-hint">{t.stripHint}</p>
      <ul
        class={styles.grid}
        ref={gridRef}
        aria-describedby="page-grid-hint"
        data-page-grid
        data-reorderable={reorderable || undefined}
        data-grouped={labelled || undefined}
        data-fit-settled={fitSettledNow || undefined}
        style={{ '--grid-cell': `${gridCell}px`, '--grid-gap': `${gridGap}px` } as any}
      >
        {items}
      </ul>
      <PageGridPreview
        previewIndex={previewIndex}
        setPreviewIndex={setPreviewIndex}
        PreviewDialog={PreviewDialog}
        tool={tool}
        plan={plan}
        fileById={fileById}
        outputTotal={outputTotal}
        drawPage={drawPage}
        rotate={rotate}
        toggleSkip={toggleSkip}
        messages={t}
      />
    </section>
  );
}
