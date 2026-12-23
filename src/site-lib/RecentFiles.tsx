import { pageForToolId } from '../data/tools.js';
import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import ConfirmDialog from '#shell/ConfirmDialog.tsx';
import { useLongPress } from '#shell/useLongPress.ts';
import { isRtlPage } from '#shell/pageDirection.ts';
import styles from './RecentFiles.module.css';
import { englishRecentFilesMessages, type RecentFilesMessages } from './recentFilesMessages';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { getDraftExpiry } from '#lib/drafts/draftPolicy.js';
import { MAX_RECENT_FILES } from '#lib/drafts/draftStore.ts';

// FileName.tsx's extension rule. Importing it would put that component in /shared/ui.js, on every page.
const STEM_AND_EXTENSION = /^(.+)(\.[^.]{0,5})$/s;

/** Recent source documents, or the starter in their place while there are none. */
export interface RecentFileItem {
  cacheId?: string;
  tool: string;
  fileName: string;
  preview?: string;
  savedAt?: number;
  /** Output page count, e.g. a Merge entry's planned page total
   * (draftStore's recency index). Shown as a second detail line when present. */
  pageCount?: number;
}

export default function RecentFiles({
  files,
  starter,
  onOpenRecent,
  onRemoveRecent,
  busy = false,
  messages = englishRecentFilesMessages,
}: {
  files: RecentFileItem[];
  /** Fills the files' place until there is one: the home page's practice document. */
  starter?: ComponentChildren;
  onOpenRecent?: (file: RecentFileItem) => void;
  /** MEM-30: called once the person has confirmed removing one tile. */
  onRemoveRecent?: (file: RecentFileItem) => void;
  busy?: boolean;
  messages?: RecentFilesMessages;
}) {
  // Hooks run before the empty early return. Null on the server and on the
  // first client render, so no dialog is ever part of the hydrated markup.
  const [confirming, setConfirming] = useState<RecentFileItem | null>(null);
  // PDK-222: with no hover, a file's X shows after a press and hold on the file.
  const listRef = useRef<HTMLUListElement>(null);
  const { selectedKey, letGo, pressProps } = useLongPress(listRef, '[data-remove]');
  if (!files.length && !starter) return null;

  const confirm = () => {
    const file = confirming;
    setConfirming(null);
    // By keyboard or screen reader no press follows to let the removed file go.
    letGo();
    if (file) onRemoveRecent?.(file);
  };

  return (
    <section data-home-recents class={files.length ? styles.card : `${styles.card} ${styles.starting}`} aria-labelledby="recent-files-heading">
      <h2 class="sr-only" id="recent-files-heading">{messages.heading}</h2>
      <ul class={styles.list} ref={listRef}>
        {!files.length && <li>{starter}</li>}
        {files.map((file, index) => {
          const meta = pageForToolId(file.tool);
          if (!meta) return null;
          const toolTitle = messages.toolTitles?.[meta.slug] ?? meta.gridTitle;
          const notice = retentionNotice(file, index, files.length, messages);
          const savedAtLabel = notice || formatSavedAt(file.savedAt, messages);
          const preview = file.preview
            ? <img
                class={styles.preview}
                src={file.preview}
                alt=""
                width="64"
                height="84"
                draggable={false}
              />
            : <svg class={styles.preview} viewBox="0 0 64 84" aria-hidden="true"><path d="M8 2h32l16 16v64H8zM40 2v18h16" fill="var(--color-surface)" stroke="var(--color-border-strong)"/><text x="32" y="54" text-anchor="middle" fill="var(--color-primary)" font-size="14">PDF</text></svg>;
          // FileName.tsx's direction rule, on a name that wraps.
          const rtlPage = isRtlPage();
          const [, stem = file.fileName, extension = ''] = STEM_AND_EXTENSION.exec(file.fileName) ?? [];
          const key = file.cacheId || `${file.tool}:${file.fileName}`;
          const { onClick, onPointerDown, ...press } = pressProps(key, () => onOpenRecent?.(file));
          return <li
            key={key}
            data-held={selectedKey === key || undefined}
            {...press}
            // Only where the CSS hides the X: on a computer a held mouse stays a slow click.
            onPointerDown={(event) => { if (matchMedia('(hover: none)').matches) onPointerDown(event); }}
          >
            {/* MEM-03: every recent entry, Merge's file set included, opens through this one button:
                the tool it belongs to already has its own work on it (draftStore.ts's one memory
                space), so there is no per-tool draft it could collide with. See openRecent in
                FileDropzone.tsx for how each resumes from here. */}
            <button
              type="button"
              class={styles.document}
              aria-label={formatMessage(messages.openRecentAriaLabel, { name: file.fileName })}
              disabled={busy}
              onClick={onClick}
            >
              {preview}
              <span class={styles.name} dir={rtlPage ? 'auto' : 'ltr'} title={file.fileName}>
                {rtlPage ? file.fileName : <><bdi>{stem}</bdi>{extension}</>}
              </span>
              {/* Tool and page count share one line: the desktop tile's height is
                  reserved for the name plus two detail lines (RecentFiles.module.css),
                  and a third one is clipped (e2e/home/recent-tile-fits.spec.js). */}
              <span class={styles.sub}>
                {toolTitle}
                {typeof file.pageCount === 'number' && ` · ${
                  file.pageCount === 1 ? messages.pageCountOne : formatMessage(messages.pageCountOther, { count: file.pageCount })
                }`}
              </span>
              {savedAtLabel && (
                // formatSavedAt resolves against the browser's locale, so
                // this is often an LTR "2 days ago" on an RTL page (/he/),
                // where the page's base direction would reorder it to
                // "days ago 2". <bdi> defaults to dir="auto": the string
                // keeps its own direction, and the localized "just now"
                // fallback comes through the same wrapper.
                <span class={styles.sub}><bdi>{savedAtLabel}</bdi></span>
              )}
            </button>
            <button
              type="button"
              class={styles.remove}
              data-remove
              aria-label={formatMessage(messages.removeAriaLabel, { name: file.fileName })}
              disabled={busy}
              onClick={() => setConfirming(file)}
            >
              <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </li>;
        })}
      </ul>
      {confirming && (
        <ConfirmDialog
          open
          titleId="recent-files-confirm-title"
          title={messages.removeTitle}
          confirmLabel={messages.removeConfirm}
          cancelLabel={messages.cancel}
          closeLabel={messages.closeDialog}
          onCancel={() => setConfirming(null)}
          onConfirm={confirm}
        >
          {formatMessage(messages.removeBody, { name: confirming.fileName })}
        </ConfirmDialog>
      )}
    </section>
  );
}

/**
 * "12 minutes ago" from a timestamp, or '' if there isn't a usable one.
 * Intl.RelativeTimeFormat is native, so this costs no dependency, and it
 * resolves "N minutes/hours/days ago" against the *browser's own* locale
 * (the `undefined` locale argument) rather than the page's content locale on
 * purpose - see RecentFilesMessages' header comment. Only the "just now"
 * fallback below 60 seconds is a literal string this module owns, so it is
 * the one piece `messages` overrides.
 */
function formatSavedAt(savedAt: number | undefined, messages: RecentFilesMessages = englishRecentFilesMessages) {
  if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) return '';
  const seconds = Math.round((savedAt - Date.now()) / 1000);
  const magnitude = Math.abs(seconds);
  if (magnitude < 60) return messages.justNow;

  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ];
  try {
    const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
    for (const [unit, size] of units) {
      if (magnitude >= size) return format.format(Math.round(seconds / size), unit);
    }
  } catch {
    // expected: Intl.RelativeTimeFormat is everywhere this app runs, but a missing
    // timestamp label is not worth throwing inside a render.
  }
  return '';
}

const DAY_MS = 24 * 60 * 60 * 1000;
// 3 days: long enough to be seen and acted on before a draft's last day,
// short enough that it only ever shows for the last ~10% of the 28-day
// window - most of a draft's life this line stays the ordinary "N days ago".
const EXPIRY_WARNING_DAYS = 3;

/**
 * What to show in place of the relative "saved N days ago" line when this
 * entry is close to falling out of the recents cache - by age (about to hit
 * the 28-day limit) or by rank (the oldest of a full 6-entry list, the next
 * one a newly opened file would evict). Age wins when both apply. Returns ''
 * when neither applies, so the caller keeps the ordinary savedAtLabel.
 * @testSeam
 */
export function retentionNotice(
  file: RecentFileItem,
  index: number,
  total: number,
  messages: RecentFilesMessages,
  now: number = Date.now(),
): string {
  if (typeof file.savedAt === 'number' && Number.isFinite(file.savedAt)) {
    const daysLeft = Math.max(1, Math.ceil((getDraftExpiry(file.savedAt) - now) / DAY_MS));
    if (daysLeft <= EXPIRY_WARNING_DAYS) {
      return daysLeft === 1 ? messages.expiresInDaysOne : formatMessage(messages.expiresInDaysOther, { count: daysLeft });
    }
  }
  if (total === MAX_RECENT_FILES && index === total - 1) {
    return formatMessage(messages.oldestKeptFile, { count: total });
  }
  return '';
}
