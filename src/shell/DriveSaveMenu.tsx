import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Check, ChevronDown } from 'lucide-preact';
import Popover from './Popover.tsx';
import { englishShellMessages } from './shellMessages.ts';
import { useToolShell } from './ToolShell.tsx';
import type { useSaveToDrive } from './pageWorkspace/useSaveToDrive.ts';
import styles from './DriveSaveMenu.module.css';

type Drive = ReturnType<typeof useSaveToDrive>;

/**
 * The small arrow joined to Download. Save to Google Drive lives in its menu (desktop only), under the tool's own ways
 * to finish where it gives some as `children`. One tap builds the file and sends it to Drive; the popup shows the status,
 * opens itself when the save starts and stays until the person closes it. Esc, Tab, a press outside and the arrow close
 * it. Portalled, so the toolbar's overflow never clips it.
 */
export default function DriveSaveMenu({ drive, label, children }: {
  drive?: Drive;
  /** The arrow's name, where the menu holds more than Drive. */
  label?: string;
  /** The tool's own menu items, handed the function that closes the menu. */
  children?: (close: () => void) => ComponentChildren;
}) {
  const labels = useToolShell().messages?.saveToDrive ?? englishShellMessages.saveToDrive;
  const name = label ?? labels.more;
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const arrowRef = useRef<HTMLButtonElement | null>(null);
  const focusOnOpen = useRef(false);
  const state = drive?.state ?? 'idle';
  const withDrive = !!drive && (drive.available || state !== 'idle');

  useEffect(() => { if (state !== 'idle') setOpen(true); }, [state]);
  useEffect(() => {
    if (!open || !focusOnOpen.current) return;
    focusOnOpen.current = false;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [open]);

  if (!children && !withDrive) return null;

  const onOpenChange = (next: boolean) => {
    focusOnOpen.current = next;
    // The menu takes its focused item with it, so the arrow gets the focus back.
    if (!next && menuRef.current?.contains(document.activeElement)) arrowRef.current?.focus({ preventScroll: true });
    setOpen(next);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Tab') { onOpenChange(false); return; }
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    if (!step || items.length === 0) return;
    e.preventDefault();
    items[(items.indexOf(e.target as HTMLElement) + step + items.length) % items.length].focus();
  };
  const saveItem = (
    <button type="button" role="menuitem" class={styles.item} onClick={drive?.save}>
      <img src="/images/brand/google-drive-2026.png" alt="" width="16" height="16" />
      {labels.save}
    </button>
  );

  return (
    <Popover
      open={open}
      onOpenChange={onOpenChange}
      placement="bottom-end"
      trigger={
        <button type="button" class={styles.arrow} data-drive-arrow aria-haspopup="menu" aria-expanded={open} aria-label={name} onClickCapture={(e) => { arrowRef.current = e.currentTarget; }}>
          <ChevronDown size={14} stroke-width={2.5} aria-hidden="true" />
        </button>
      }
      content={
        <div class={styles.menu} role="menu" aria-label={name} ref={menuRef} onKeyDown={onKeyDown}>
          {children?.(() => onOpenChange(false))}
          {children && withDrive && <div class={styles.line} role="separator" />}
          {withDrive && state === 'idle' && saveItem}
          {state === 'saving' && <p class={styles.note} role="status">{labels.saving}</p>}
          {state === 'saved' && (
            <div class={styles.saved} data-drive-saved>
              <Check size={16} stroke-width={2.5} aria-hidden="true" />
              <span role="status">{labels.saved}</span>
              {drive?.link && <a class={styles.open} href={drive.link} target="_blank" rel="noopener" role="menuitem" aria-label={labels.open}>{labels.openShort}</a>}
            </div>
          )}
          {state === 'failed' && (
            <>
              <p class={styles.note} role="status">{labels.failed}</p>
              {saveItem}
            </>
          )}
        </div>
      }
    />
  );
}
