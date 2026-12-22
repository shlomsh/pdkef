import { useEffect, useRef, useState } from 'preact/hooks';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-preact';
import ToolbarMenu from '#editor-ui/ToolbarMenu.tsx';
import type { PresetKey } from '../lib/find/types.ts';
import { coverAllQueueStep } from '../lib/find/coverAllQueue.ts';
import styles from './FindBar.module.css';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import type { RedactMessages } from '../messages.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';

/** What a found match becomes. Whiteout is left out on purpose: it hides
 * text on a white page only, and a search result is exactly where that
 * assumption would go unchecked. */
export type FindRedactStyle = 'blackout' | 'blur';

export interface FindSummary {
  /** Matches not yet under a redaction box. */
  open: number;
  /** Matches already covered. */
  covered: number;
  /** 1-based position of the current match among all matches, or 0. */
  position: number;
  total: number;
  pages: number;
  /** Pages read so far, while the text is still being read. */
  reading: { done: number; of: number } | null;
  failed: boolean;
  currentCovered: boolean;
  /** Pages in the document. */
  numPages: number;
  /** Pages read so far that hold no searchable text. */
  pagesWithoutText: number;
}

/**
 * PDK-183: "No matches" alone would read as "it is not in the file" when some pages had no text to search.
 * A kind of detail is only ever a best effort, so finding none never says there are none.
 */
function noMatchesText({ pagesWithoutText, numPages }: FindSummary, preset: PresetKey | null, t: RedactMessages): string {
  if (pagesWithoutText > 0 && pagesWithoutText === numPages) return t.findNoText;
  if (preset) return t.findNoneSpotted;
  if (pagesWithoutText === 0) return t.findNoMatches;
  return pagesWithoutText === 1 ? t.findNoMatchesOnePageNoText : formatMessage(t.findNoMatchesPagesNoText, { count: pagesWithoutText });
}

/** PDK-201: every match found is covered, and some pages could not be searched. Said then, not while matches are still open. */
function pagesLeftByEye({ open, covered, reading, failed, pagesWithoutText }: FindSummary, t: RedactMessages): string {
  if (covered === 0 || open > 0 || reading || failed || pagesWithoutText === 0) return '';
  return pagesWithoutText === 1 ? t.findThenOnePageNoText : formatMessage(t.findThenPagesNoText, { count: pagesWithoutText });
}

interface FindStatus {
  /** The full sentence, for wider screens and screen readers. */
  long: string;
  /** For a phone: the count alone, plus whatever the person has to read whole. */
  short: string;
  /** A sentence the person has to read whole, so it wraps instead of being cut off. */
  wraps: boolean;
}

function findStatus(summary: FindSummary, { searching, queued, preset }: { searching: boolean; queued: boolean; preset: PresetKey | null }, t: RedactMessages): FindStatus {
  const same = (text: string, wraps = false): FindStatus => ({ long: text, short: text, wraps });
  if (summary.failed) return same(t.findFailed, true);
  const reading = summary.reading ? formatMessage(t.findReading, { done: summary.reading.done, of: summary.reading.of }) : '';
  if (!searching) return same(reading);
  if (summary.total === 0) return summary.reading ? same(reading) : same(noMatchesText(summary, preset, t), preset !== null || summary.pagesWithoutText > 0);
  let long = formatMessage(t.findPosition, { position: summary.position, total: summary.total });
  if (summary.pages > 1) long += formatMessage(t.findOnPages, { pages: summary.pages });
  if (summary.covered > 0) long += formatMessage(t.findCovered, { covered: summary.covered });
  if (summary.reading) long += formatMessage(queued ? t.findThenCovering : t.findReadingAfter, { reading });
  const byEye = pagesLeftByEye(summary, t);
  return { long: long + byEye, short: `${summary.position}/${summary.total}${byEye}`, wraps: byEye !== '' };
}

/**
 * RED-02: the find row under Redact's toolbar. Presentational only - the
 * island owns the query, the matches and every edit. It proposes; the person
 * decides which matches become boxes, one at a time or all at once.
 */
export default function FindBar({
  term,
  preset,
  onTermChange,
  onPresetChange,
  summary,
  onPrev,
  onNext,
  redactStyle,
  onRedactStyleChange,
  onRedactCurrent,
  onRedactAll,
  onClose,
}: {
  term: string;
  preset: PresetKey | null;
  onTermChange: (term: string) => void;
  onPresetChange: (preset: PresetKey | null) => void;
  summary: FindSummary;
  onPrev: () => void;
  onNext: () => void;
  redactStyle: FindRedactStyle;
  onRedactStyleChange: (style: FindRedactStyle) => void;
  onRedactCurrent: () => void;
  onRedactAll: () => void;
  onClose: () => void;
}) {
  const t = useRedactMessages();
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { inputRef.current?.focus(); }, []);
  // RED-38: Cover all pressed mid-read waits for every page, then fires once
  // through the same callback. Closing Find unmounts the bar, which cancels it.
  const [queued, setQueued] = useState(false);
  const onRedactAllRef = useRef(onRedactAll);
  onRedactAllRef.current = onRedactAll;
  const isReading = summary.reading !== null;
  const step = coverAllQueueStep({ queued, reading: isReading, failed: summary.failed, open: summary.open });
  useEffect(() => {
    if (step === 'deliver') onRedactAllRef.current();
    if (step === 'deliver' || step === 'drop') setQueued(false);
  }, [step]);

  const searching = preset !== null || term.trim() !== '';
  const hasMatches = summary.total > 0;

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      if (event.shiftKey) onPrev(); else onNext();
    } else if (event.key === 'Escape') {
      // Escape in Find closes Find only; the island's window listener must
      // not also disarm the tool.
      event.preventDefault();
      event.stopPropagation();
      setQueued(false);
      onClose();
    }
  };

  const status = findStatus(summary, { searching, queued, preset }, t);

  return (
    <div className={styles['find-bar']} role="search" aria-label={t.findAndCover} data-redact-find-bar>
      <div className={styles.field}>
        <Search size={16} aria-hidden="true" className={styles['field-icon']} />
        {preset ? (
          <span className={styles.chip} data-redact-find-preset-chip>
            <span className={styles['chip-label']}>{t.presetLabels[preset]}</span>
            <button type="button" className={styles['chip-clear']} onClick={() => { onPresetChange(null); inputRef.current?.focus(); }} aria-label={t.clear}>
              <X size={12} aria-hidden="true" />
            </button>
          </span>
        ) : null}
        <input
          ref={inputRef}
          type="search"
          dir="auto"
          className={styles.input}
          value={preset ? '' : term}
          placeholder={preset ? '' : t.findTitle}
          aria-label={t.findTitle}
          onInput={(event) => {
            setQueued(false);
            if (preset) onPresetChange(null);
            onTermChange((event.target as HTMLInputElement).value);
          }}
          onKeyDown={onKeyDown}
          spellcheck={false}
          autocomplete="off"
          data-redact-find-input
        />
        <ToolbarMenu
          title={t.kindsOfDetail}
          triggerClassName={styles['preset-trigger']}
          triggerAttrs={{ 'data-redact-find-presets': true }}
          triggerContent={<><span>{t.kinds}</span><ChevronDown size={14} aria-hidden="true" /></>}
          items={(Object.keys(t.presetLabels) as PresetKey[]).map((key) => ({
            label: t.presetLabels[key],
            onSelect: () => { onPresetChange(key); inputRef.current?.focus(); },
            attrs: { 'data-redact-find-preset': key },
          }))}
        />
      </div>

      <span className={`${styles.status}${status.wraps ? ` ${styles['status-wrap']}` : ''}`} data-redact-find-status-box>
        <span className={styles['status-long']} aria-live="polite" data-redact-find-status>{status.long}</span>
        <span className={styles['status-short']} aria-hidden="true">{status.short}</span>
      </span>

      <div className={styles.nav}>
        <button type="button" className={styles['icon-button']} onClick={onPrev} disabled={!hasMatches} title={t.previousMatch} aria-label={t.previousMatch}>
          <ChevronUp size={18} aria-hidden="true" />
        </button>
        <button type="button" className={styles['icon-button']} onClick={onNext} disabled={!hasMatches} title={t.nextMatch} aria-label={t.nextMatch}>
          <ChevronDown size={18} aria-hidden="true" />
        </button>
      </div>

      <div className={styles.segmented} role="group" aria-label={t.coverWith}>
        {(['blackout', 'blur'] as const).map((style) => (
          <button
            key={style}
            type="button"
            aria-pressed={redactStyle === style}
            className={`${styles.segment}${redactStyle === style ? ` ${styles.selected}` : ''}`}
            onClick={() => onRedactStyleChange(style)}
          >
            {t.toolCopy[style].button}
          </button>
        ))}
      </div>

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.action}
          onClick={onRedactCurrent}
          disabled={!hasMatches || summary.currentCovered}
          data-redact-find-this
        >
          {t.coverThis}
        </button>
        <button
          type="button"
          className={`${styles.action} ${styles.primary}`}
          onClick={() => {
            if (isReading) setQueued((was) => !was);
            else onRedactAll();
          }}
          aria-pressed={isReading ? queued : undefined}
          disabled={isReading ? !searching : summary.open === 0}
          data-redact-find-all
        >
          {!isReading && summary.open > 0 ? formatMessage(t.coverAllCount, { count: summary.open }) : t.coverAll}
        </button>
      </div>

      <button type="button" className={`${styles['icon-button']} ${styles.close}`} onClick={onClose} title={t.closeFind} aria-label={t.closeFind} data-redact-find-close>
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
