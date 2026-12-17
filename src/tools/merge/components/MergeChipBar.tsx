import type { ComponentChildren, RefObject } from 'preact';
import { ChevronDown, ChevronUp, FilePlus, Shrink, FileSignature, LockKeyhole, X as XIcon } from 'lucide-preact';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { formatFileSize } from '#lib/text/format.js';
import FileName from '#shell/FileName.tsx';
import PhoneFinish from '#shell/pageWorkspace/PhoneFinish.tsx';
import docStyles from './MergeDocument.module.css';
import { tagStyle } from './tagStyle.ts';
import { useChipFold } from '../hooks/useChipFold.ts';
import type { FileEntry } from '../lib/mergeModel.ts';
import type { MergeMessages } from '../messages';
import type { PreparedMerge } from '../hooks/usePreparedMerge.ts';
import type { useDownloadFlow } from '#shell/pageWorkspace/useDownloadFlow.ts';

interface MergeChipBarProps {
  entries: FileEntry[];
  chipListRef: RefObject<HTMLUListElement>;
  onRemove: (id: number) => void;
  /** Add files: the last chip in the row. */
  onAdd: () => void;
  addLabel: string;
  addAriaLabel: string;
  /** The restore sentence's phone placement (review P2, item 3). */
  showPickedUp: boolean;
  isRestoredWorkspace: boolean;
  onStartFresh: () => void;
  t: MergeMessages;
}

interface MergePhoneDownloadProps {
  downloadFlow: ReturnType<typeof useDownloadFlow>;
  prepared: PreparedMerge;
  fileName: string;
  detail: string;
  t: MergeMessages;
  /** The rating prompt, shown inside the finish strip. */
  rating: ComponentChildren;
}

/* Below 1024px, the quiet Download beside the file name in the sticky header
   (Shlomi, 2026-12-17), doing exactly what the completion row's Download
   does in each state (same link, same handlers); the done strip hangs under
   the header. */
export function MergePhoneDownload({ downloadFlow, prepared, fileName, detail, t, rating }: MergePhoneDownloadProps) {
  return (
    <div class={docStyles['phone-download']} data-chip-download>
      <PhoneFinish
        flow={downloadFlow}
        prepared={prepared}
        fileName={fileName}
        detail={detail}
        handoffs={[
          { tool: 'compress', label: t.handoffCompress, Icon: Shrink, ...(prepared.blob ? { detail: formatFileSize(prepared.blob.size) } : {}) },
          { tool: 'sign', label: t.handoffSign, Icon: FileSignature },
        ]}
        labels={{ download: t.downloadShort, ready: t.mergedReady, closeStrip: t.closeStrip, handoffFailed: t.handoffFailed, nothing: t.allSkipped }}
        stripAttrs={{ 'data-merge-done-strip': true }}
      >
        {rating}
      </PhoneFinish>
    </div>
  );
}

/* Phone and tablet chip rows: replace the rail's file list below 1024px.
   Shlomi (2026-12-17): the chips wrap, two rows at most, then "+N more"
   opens the rest in place, and Add is the last chip. Sort, Undo, Redo and
   Clear all are in the tool row below. */
export default function MergeChipBar({
  entries, chipListRef, onRemove, onAdd, addLabel, addAriaLabel, showPickedUp, isRestoredWorkspace, onStartFresh, t,
}: MergeChipBarProps) {
  const fold = useChipFold(entries.map((entry) => entry.id));
  return (
    <>
      <p class="sr-only" id="reorder-hint">{t.reorderHint}</p>
      <div class={docStyles['chip-block']} data-chip-bar>
        {showPickedUp ? (
          /* The rail's own "Picked up..." sentence is CSS-hidden on phones;
             this is the phone placement, same 5-second window, then nothing.
             Over the chips, which scroll, never in the sticky header. */
          <span class={docStyles['header-draft-chip']} role="status">
            {t.pickedUp}
            {' '}
            <button type="button" class={docStyles['start-fresh']} onClick={onStartFresh}>{t.startFresh}</button>
          </span>
        ) : isRestoredWorkspace ? (
          /* QUAL-10: keep the line's height once the sentence times out, so
             nothing below it moves. */
          <span class={docStyles['header-draft-chip']} aria-hidden="true" />
        ) : null}
        <div class={docStyles['chip-flow']} ref={fold.flowRef} data-chip-flow>
        <ul
          data-testid="chip-row"
          role="list"
          class={docStyles['chip-row']}
          ref={chipListRef}
        >
          {entries.map((entry, index) => (
            <li
              key={entry.id}
              class={docStyles.chip}
              data-chip
              data-id={entry.id}
              data-file-id={entry.id}
              data-link-row
              style={tagStyle(index)}
              data-locked={entry.error === 'encrypted' ? '' : undefined}
              data-folded={index >= fold.shown ? '' : undefined}
            >
              <span class={docStyles['chip-pill']}>
                <span class={docStyles['chip-tag']} aria-hidden="true" />
                <FileName name={entry.file.name} className={docStyles['chip-name']} extension={false} />
                {/* No page count (2026-12-17): each file's pages are its band in the grid. */}
                {entry.error === 'encrypted' && (
                  <span
                    data-testid="chip-pages"
                    class={docStyles['chip-pages']}
                    title={t.protectedOwnerOnlyTitle}
                  >
                    <LockKeyhole size={12} aria-hidden="true" />
                    <span class="sr-only">{t.protectedOwnerOnlyTitle}</span>
                  </span>
                )}
                <button
                  type="button"
                  class={docStyles['chip-remove']}
                  data-chip-remove
                  aria-label={formatMessage(t.removeLabel, { name: entry.file.name })}
                  onClick={() => onRemove(entry.id)}
                >
                  <XIcon size={14} aria-hidden="true" />
                </button>
              </span>
            </li>
          ))}
        </ul>
        {fold.folds && (
          <button
            type="button"
            class={docStyles['chip-tap']}
            data-chip-more
            aria-expanded={fold.expanded}
            onClick={fold.toggle}
          >
            <span class={`${docStyles['chip-pill']} ${docStyles['chip-more']}`}>
              {fold.expanded ? t.fewerFiles : formatMessage(t.moreFiles, { count: entries.length - fold.shown })}
              {fold.expanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
            </span>
          </button>
        )}
        <button type="button" class={docStyles['chip-tap']} data-chip-add aria-label={addAriaLabel} onClick={onAdd}>
          <span class={`${docStyles['chip-pill']} ${docStyles['chip-add']}`}>
            <FilePlus size={14} aria-hidden="true" />{addLabel}
          </span>
        </button>
        </div>
      </div>
    </>
  );
}
