import type { RefObject } from 'preact';
import { LockKeyhole, File as FileIcon, FilePlus, Trash2 } from 'lucide-preact';
import { formatMessage } from '#lib/text/formatMessage.ts';
import FileName from '#shell/FileName.tsx';
import SortMenu from '#shell/SortMenu.tsx';
import { workspaceStyles } from '#shell/pageWorkspace/PageWorkspace.tsx';
import railStyles from './MergeRail.module.css';
import { tagStyle } from './tagStyle.ts';
import { useMoreBelow } from '../hooks/useMoreBelow.ts';
import type { FileEntry } from '../lib/mergeModel.ts';
import type { OrderMenu } from '../lib/mergeView.ts';
import type { MergeMessages } from '../messages';
import type { ShellMessages } from '#shell/shellMessages.ts';

interface MergeRailContentProps {
  entries: FileEntry[];
  listRef: RefObject<HTMLUListElement>;
  canReorderFiles: boolean;
  /** The order menu; null while there is one file and nothing to order. */
  order: OrderMenu | null;
  onOrderChange: (value: string) => void;
  onRemove: (id: number) => void;
  onRowKeyDown: (event: KeyboardEvent, id: number) => void;
  onRowClick: (id: number) => void;
  onAdd: () => void;
  onClear: () => void;
  t: MergeMessages;
  sm: ShellMessages;
}

export default function MergeRailContent({
  entries, listRef, canReorderFiles, order, onOrderChange, onRemove, onRowKeyDown, onRowClick, onAdd, onClear, t, sm,
}: MergeRailContentProps) {
  useMoreBelow(listRef);
  return (
    <>
      <div class={railStyles['list-head']} data-list-head>
        <span class={railStyles['list-count']}>
          {entries.length === 1 ? t.fileSummaryOne : formatMessage(t.fileSummaryMany, { count: entries.length })}
        </span>
        {order && <SortMenu label={t.sortFilesLabel} ariaLabel={t.sortLabel} {...order} onChange={onOrderChange} hideLabel alignEnd />}
      </div>

      <ul class={railStyles['file-list']} ref={listRef} aria-describedby="reorder-hint">
        {entries.map((entry, index) => (
          <li
            key={entry.id}
            class={railStyles['file-row']}
            data-id={entry.id}
            data-file-id={entry.id}
            data-link-row
            data-error={(entry.error === 'unreadable' && !entry.outOfMemory) || entry.error === 'moved' ? entry.error : undefined}
            data-locked={entry.error === 'encrypted' ? '' : undefined}
            onClick={() => onRowClick(entry.id)}
          >
            {/* A whole-file move is also the quickest way back from
                an interleaved page plan: it regroups that file's
                pages in the newly selected file order. */}
            {canReorderFiles && (
              <span
                class={railStyles.grip}
                tabIndex={0}
                role="button"
                aria-label={formatMessage(t.dragHandleLabel, { name: entry.file.name, position: index + 1, total: entries.length })}
                onKeyDown={(e) => { e.stopPropagation(); onRowKeyDown(e, entry.id); }}
                onClick={(e) => e.stopPropagation()}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <circle cx="5" cy="3" r="1.4" fill="currentColor" />
                  <circle cx="11" cy="3" r="1.4" fill="currentColor" />
                  <circle cx="5" cy="8" r="1.4" fill="currentColor" />
                  <circle cx="11" cy="8" r="1.4" fill="currentColor" />
                  <circle cx="5" cy="13" r="1.4" fill="currentColor" />
                  <circle cx="11" cy="13" r="1.4" fill="currentColor" />
                </svg>
              </span>
            )}
            <span class={railStyles['tag-square']} style={tagStyle(index)} aria-hidden="true" />
            <FileName name={entry.file.name} className={railStyles['file-name']} />
            {entry.error === 'encrypted' ? (
              <span
                data-testid="file-pages"
                class={railStyles['file-pages']}
                title={t.protectedOwnerOnlyTitle}
              >
                <LockKeyhole size={12} aria-hidden="true" />
                <span class="sr-only">{t.protectedOwnerOnlyTitle}</span>
              </span>
            ) : entry.error === 'moved' ? (
              <span data-testid="file-pages" class={railStyles['file-pages']}>{t.rowMoved}</span>
            ) : (
              <span
                data-testid="file-pages"
                class={railStyles['file-pages']}
              >
                <FileIcon size={12} aria-hidden="true" />
                {entry.pageCount ?? '…'}
              </span>
            )}
            <button
              type="button"
              class={railStyles['file-remove']}
              aria-label={formatMessage(t.removeLabel, { name: entry.file.name })}
              onClick={(e) => { e.stopPropagation(); onRemove(entry.id); }}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
              </svg>
            </button>
          </li>
        ))}
      </ul>

      <div class={workspaceStyles['quiet-row']} data-quiet-row>
        {/* Clear all empties the list, so it is the quiet one of the two, away from Add files. */}
        <button type="button" class={workspaceStyles['quiet-button']} onClick={onAdd}><FilePlus size={16} aria-hidden="true" />{sm.addLabel}</button>
        <button type="button" class={railStyles['clear-all']} onClick={onClear}><Trash2 size={16} aria-hidden="true" />{sm.clearLabel}</button>
      </div>
    </>
  );
}
