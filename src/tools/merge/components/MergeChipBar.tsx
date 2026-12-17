import type { ComponentChildren, RefObject } from 'preact';
import { FilePlus, Shrink, FileSignature, LockKeyhole, X as XIcon } from 'lucide-preact';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { formatFileSize } from '#lib/text/format.js';
import FileName from '#shell/FileName.tsx';
import PhoneFinish from '#shell/pageWorkspace/PhoneFinish.tsx';
import docStyles from './MergeDocument.module.css';
import { tagStyle } from './tagStyle.ts';
import { useChipRows } from '../hooks/useChipRows.ts';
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

/* The restore sentence's phone placement (review P2, item 3): the rail's own
   copy is CSS-hidden on phones, so for its 5 seconds this takes the touch
   hint's line, under the pinned chips, never pinned itself. */
export function MergeRestoreNote({ onStartFresh, t }: { onStartFresh: () => void; t: MergeMessages }) {
  return (
    <span class={docStyles['restore-note']} role="status">
      {t.pickedUp}
      {' '}
      <button type="button" class={docStyles['start-fresh']} onClick={onStartFresh}>{t.startFresh}</button>
    </span>
  );
}

/* Phone and tablet chip rows: replace the rail's file list below 1024px.
   Shlomi (2026-12-17): two rows, never more, pinned under the name line;
   when the files outgrow the card the two rows slide sideways. Add is the
   last chip. Sort, Undo, Redo and Clear all are in the tool row below. */
export default function MergeChipBar({ entries, chipListRef, onRemove, onAdd, addLabel, addAriaLabel, t }: MergeChipBarProps) {
  const rows = useChipRows();
  const slides = rows.width !== undefined;
  return (
    <>
      <p class="sr-only" id="reorder-hint">{t.reorderHint}</p>
      <div class={docStyles['chip-block']} data-chip-bar>
        <div class={docStyles['chip-scroll']} ref={rows.scrollRef} data-chip-scroll data-slides={slides ? '' : undefined}>
          <div
            class={docStyles['chip-flow']}
            ref={rows.flowRef}
            data-chip-flow
            style={slides ? { width: `${rows.width}px` } : undefined}
          >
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
            <button type="button" class={docStyles['chip-tap']} data-chip-add aria-label={addAriaLabel} onClick={onAdd}>
              <span class={`${docStyles['chip-pill']} ${docStyles['chip-add']}`}>
                <FilePlus size={14} aria-hidden="true" />{addLabel}
              </span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
