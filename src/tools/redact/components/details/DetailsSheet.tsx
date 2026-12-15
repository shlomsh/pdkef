import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { useModalDialog } from '#shell/useModalDialog.ts';
import { expandDetailEdits } from '../../lib/detailEdits.js';
import type { DetailEdit, DetailEdits } from '../../lib/detailEdits.js';
import type { DetailRow } from '../../lib/details/describeDetails.ts';
import { useRedactMessages } from '../../state/redactMessagesContext.tsx';
import styles from './Details.module.css';

interface Props {
  open: boolean;
  rows: DetailRow[];
  edits: DetailEdits;
  onEdit: (id: string, edit: DetailEdit) => void;
  onRestore: (id: string) => void;
  onClose: () => void;
  /** pdf-lib cannot read this file: the one line takes the place of the rows. */
  unavailable?: boolean;
}

type RowState = 'kept' | 'deleted' | 'altered' | 'implied' | 'editing';

const detailValue = (row: DetailRow, text: string) => (
  row.iso ? <time dateTime={row.iso}>{text}</time> : <bdi>{text}</bdi>
);

/**
 * RED-59: every detail the file carries, each one the person's to keep, alter
 * or delete. A `<dialog>` opened with showModal() like ConfirmDialog (top
 * layer, so it shows in real full screen); Escape is captured so it closes
 * the sheet, or cancels an edit in progress, and nothing else.
 */
export function DetailsSheet({ open, rows, edits, onEdit, onRestore, onClose, unavailable = false }: Props) {
  const t = useRedactMessages();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const implied = expandDetailEdits(edits);
  const onEscape = useCallback(() => {
    if (editingId !== null) {
      pendingFocus.current = { id: editingId, action: 'edit' };
      setEditingId(null);
    } else closeRef.current();
  }, [editingId]);
  // Where focus goes once the row has re-rendered into its next state.
  const pendingFocus = useRef<{ id: string; action: 'edit' | 'delete' | 'undo' } | null>(null);
  useModalDialog(dialogRef, open, onEscape);

  useEffect(() => {
    if (!open) setEditingId(null);
  }, [open]);

  useEffect(() => {
    if (editingId !== null) inputRef.current?.focus();
  }, [editingId]);

  // The button that was pressed is gone or changed, so focus follows the person to the row's next one.
  useEffect(() => {
    const target = pendingFocus.current;
    if (!target || editingId !== null) return;
    const button = dialogRef.current?.querySelector<HTMLElement>(`[data-detail-row="${CSS.escape(target.id)}"] [data-action="${target.action}"]`);
    if (button) {
      button.focus();
      pendingFocus.current = null;
    }
  });

  const currentText = (row: DetailRow) => {
    const edit = edits[row.id];
    return edit?.action === 'alter' ? edit.value : row.text;
  };

  const startEdit = (row: DetailRow) => {
    setDraft(currentText(row));
    setEditingId(row.id);
  };

  const commit = (row: DetailRow) => {
    const value = draft.trim();
    pendingFocus.current = { id: row.id, action: 'edit' };
    setEditingId(null);
    if (value === '' || value === row.text) onRestore(row.id);
    else if (value !== currentText(row)) onEdit(row.id, { action: 'alter', value });
  };

  // Closing never throws a typed value away: the active edit commits first, by the row's Done rule.
  const closeSheet = () => {
    const active = editingId === null ? undefined : rows.find((r) => r.id === editingId);
    if (active) commit(active);
    onClose();
  };
  const closeRef = useRef(closeSheet);
  closeRef.current = closeSheet;

  const stateOf = (row: DetailRow): RowState => {
    if (editingId === row.id) return 'editing';
    const edit = edits[row.id];
    if (edit?.action === 'delete') return 'deleted';
    if (edit?.action === 'alter') return 'altered';
    if (implied[row.id]?.action === 'delete') return 'implied';
    return 'kept';
  };

  // The accessible name carries the row ("Delete Title"); a comment attachment adds its file name.
  const nameOf = (row: DetailRow) => (row.id.startsWith('attachment:') ? `${row.label} ${row.text}` : row.label);
  const remove = (row: DetailRow) => {
    pendingFocus.current = { id: row.id, action: 'undo' };
    onEdit(row.id, { action: 'delete' });
  };
  const undo = (row: DetailRow) => {
    pendingFocus.current = { id: row.id, action: row.editable ? 'edit' : 'delete' };
    onRestore(row.id);
  };

  return (
    <dialog
      ref={dialogRef}
      class={styles.sheet}
      aria-labelledby="details-sheet-title"
      onClose={() => { if (open) closeSheet(); }}
      onClick={(event) => { if (event.target === event.currentTarget) closeSheet(); }}
    >
      <div class={styles.sheetHeader}>
        <h3 id="details-sheet-title">{t.details.title}</h3>
        <button type="button" class={styles.done} onClick={closeSheet}>{t.details.close}</button>
      </div>
      {unavailable && rows.length === 0 && <p data-details-unavailable class={styles.footer}>{t.picturesOnlyUnavailable}</p>}
      <ul class={styles.rows}>
        {rows.map((row) => {
          const state = stateOf(row);
          const struck = state === 'deleted' || state === 'implied';
          return (
            <li key={row.id} class={styles.row} data-detail-row={row.id} data-detail-state={state}>
              <span class={styles.label}>{row.label}</span>
              {state === 'editing' ? (
                <>
                  <input
                    ref={inputRef}
                    class={styles.input}
                    value={draft}
                    aria-label={row.label}
                    dir="auto"
                    onInput={(event) => setDraft((event.target as HTMLInputElement).value)}
                    onKeyDown={(event) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); commit(row); } }}
                  />
                  <span class={styles.actions}>
                    <button type="button" class={styles.action} data-action="done" aria-label={`${t.details.done} ${nameOf(row)}`} onClick={() => commit(row)}>{t.details.done}</button>
                  </span>
                </>
              ) : (
                <>
                  <span class={styles.value}>
                    {state === 'deleted' && <span class="sr-only">{t.details.deletedPrefix}</span>}
                    {state === 'altered' && <span class="sr-only">{t.details.alteredPrefix}</span>}
                    {struck ? <s>{detailValue(row, row.text)}</s> : detailValue(row, currentText(row))}
                    {state === 'implied' && <span class={styles.implied}>{t.details.implied}</span>}
                  </span>
                  <span class={styles.actions}>
                    {state === 'deleted' && (
                      <button type="button" class={styles.action} data-action="undo" aria-label={`${t.details.undo} ${nameOf(row)}`} onClick={() => undo(row)}>{t.details.undo}</button>
                    )}
                    {(state === 'kept' || state === 'altered') && (
                      <>
                        {row.editable && (
                          <button type="button" class={styles.action} data-action="edit" aria-label={`${t.details.edit} ${nameOf(row)}`} onClick={() => startEdit(row)}>{t.details.edit}</button>
                        )}
                        <button type="button" class={styles.action} data-action="delete" aria-label={`${t.details.delete} ${nameOf(row)}`} onClick={() => remove(row)}>{t.details.delete}</button>
                      </>
                    )}
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <p class={styles.thumbs}><span aria-hidden="true">✓</span> {t.details.thumbs}</p>
    </dialog>
  );
}
