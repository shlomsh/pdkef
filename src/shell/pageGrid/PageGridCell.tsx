import type { JSX } from 'preact';
import { Download } from 'lucide-preact';
import styles from './PageGrid.module.css';
import { PageCellActions, PageCellButton, cellActionStyles } from './PageCellActions.tsx';
import FileName from '../FileName.tsx';
import type { PlanEntry } from '#lib/pages/pagePlan.ts';
import { type PageGridMessages } from '../shellMessages';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { EyeIcon, HiddenMark } from '../HiddenEye.tsx';
import { cellGeometry } from './cellGeometry.ts';
import type { GridSource } from './useThumbnailSources.ts';
import type { CellAction } from './PageGrid.tsx';

interface PageGridCellProps {
  entry: PlanEntry;
  /** Place in the plan. */
  index: number;
  /** Output page number, and how many the output has. */
  position: number;
  outputTotal: number;
  file: GridSource;
  /** Which of the six tag colours the file takes. */
  tagIndex: number;
  /** The file's tag, on the first cell of a short run only. */
  tag: { name: string; style: Record<string, string> } | null;
  labelSources: boolean;
  thumbnail: string | undefined;
  aspect: number | undefined;
  /** Called with the thumbnail's own width / height once it loads. */
  onAspect: (aspect: number) => void;
  /** The columns the grid gives this page. */
  span: 1 | 2;
  gridBase: { w: number; h: number };
  selected: boolean;
  press: JSX.HTMLAttributes<HTMLLIElement>;
  onKeyDown: (event: KeyboardEvent) => void;
  onFocus: () => void;
  rotate: (key: string, position: number) => void;
  toggleSkip: (key: string, position: number) => void;
  action: CellAction | null;
  messages: PageGridMessages;
}

export default function PageGridCell({
  entry, index, position, outputTotal, file, tagIndex, tag, labelSources, thumbnail, aspect, onAspect, span, gridBase,
  selected, press, onKeyDown, onFocus, rotate, toggleSkip, action, messages: t,
}: PageGridCellProps) {
  const { cellStyle, thumbStyle } = cellGeometry(entry, aspect, span, gridBase);
  // The file's colour and this page's stagger step: CSS reads both (the band,
  // the linked highlight, the download moment), the markup only supplies them.
  const pageVars = {
    '--tag-color': `var(--color-tag-${tagIndex + 1})`,
    '--moment-delay': `${Math.min(index, 15) * 40}ms`,
  } as any;
  const label = formatMessage(t.pageItemLabel, {
    number: position,
    total: outputTotal,
    file: file.file.name,
    state: entry.skipped ? t.skippedState : '',
  });
  return (
    <li
      class={`${styles.page} ${cellActionStyles.host}`}
      data-key={entry.key}
      data-file-id={entry.fileId}
      data-rotation={entry.rotation || undefined}
      data-skipped={entry.skipped || undefined}
      data-selected={selected || undefined}
      style={{ ...cellStyle, ...pageVars }}
      tabIndex={0}
      aria-label={label}
      {...press}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
    >
      {/* Reserved strip: every cell carries this, at the same height,
          whether or not it is a run's first cell - that is what keeps
          every thumbnail below it aligned to one row, tag or no tag. */}
      {labelSources && (
        <span class={styles['cell-tag']}>
          {tag && (
            <>
              <span class={styles['cell-tag-square']} style={tag.style} aria-hidden="true" />
              <FileName name={tag.name} className={styles['cell-tag-name']} extension={false} />
            </>
          )}
        </span>
      )}
      <span class={styles['thumb-box']} data-thumb-box>
        {labelSources && <span class={styles.band} data-band aria-hidden="true" />}
        {thumbnail ? (
          <img
            class={styles.thumb}
            src={thumbnail}
            alt=""
            draggable={false}
            loading="lazy"
            style={thumbStyle}
            ref={(img: HTMLImageElement | null) => {
              // Already decoded at mount (cache hit): arrive without waiting for onLoad.
              if (img?.complete && img.naturalWidth) img.dataset.ready = '';
            }}
            onLoad={(event) => {
              const img = event.currentTarget as HTMLImageElement;
              img.dataset.ready = '';
              if (img.naturalWidth && img.naturalHeight) onAspect(img.naturalWidth / img.naturalHeight);
            }}
          />
        ) : file.error && file.error !== 'moved' ? (
          <span class={styles['lock-glyph']} aria-hidden="true">L</span>
        ) : null}
        {entry.skipped && <HiddenMark className={styles['hidden-mark']} size={28} />}
      </span>
      <span class={styles.number} data-page-number>{position}</span>
      {/* Every card reserves the same state line. Previously only a skipped
          card rendered this flex child, making that card taller; because
          cards are bottom-aligned, its thumbnail jumped upward. */}
      <span
        class={styles['skipped-word']}
        data-visible={entry.skipped || undefined}
        aria-hidden={!entry.skipped}
      >
        {entry.skipped ? t.skippedBadge.toLowerCase() : '\u00a0'}
      </span>
      <PageCellActions>
        <PageCellButton
          label={formatMessage(t.rotatePage, { number: position })}
          tip={t.tipRotate}
          onClick={() => rotate(entry.key, position)}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M13 8a5 5 0 1 1-1.5-3.6" />
            <path d="M13 2v3h-3" />
          </svg>
        </PageCellButton>
        <PageCellButton
          label={formatMessage(entry.skipped ? t.includePage : t.skipPage, { number: position })}
          tip={entry.skipped ? t.tipBringBack : t.tipSkip}
          pressed={entry.skipped}
          onClick={() => toggleSkip(entry.key, position)}
        >
          <EyeIcon open={entry.skipped} size={16} />
        </PageCellButton>
        {action && (
          <a
            class={cellActionStyles.action}
            href={action.href}
            download={action.download}
            aria-label={action.label}
            onClick={(event) => { event.stopPropagation(); action.onActivate?.(); }}
          >
            <span class={cellActionStyles.glyph} aria-hidden="true"><Download size={16} strokeWidth={1.8} /></span>
            <span class={cellActionStyles.tip} data-tip aria-hidden="true">{action.tip}</span>
          </a>
        )}
      </PageCellActions>
    </li>
  );
}
