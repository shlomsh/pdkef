import { useEffect, useRef } from 'preact/hooks';

const itemsIn = (menu: HTMLElement | null) => [...(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

/** The up and down arrows walk a menu's items, round from the last to the first. */
export function walkItems(e: KeyboardEvent) {
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (!step) return;
  const items = itemsIn(e.currentTarget as HTMLElement);
  e.preventDefault();
  items[(items.indexOf(e.target as HTMLElement) + step + items.length) % items.length]?.focus();
}

/**
 * A Popover menu sits at the end of the page, out of Tab's way. One opened by a key takes focus and gives it back to its
 * button as it closes; a pointer's menu leaves focus alone. `rootRef` goes on the button's wrapper, `menuRef` on the menu.
 */
export function useMenuKeys(open: boolean) {
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const byKey = useRef(false);
  useEffect(() => { if (open && byKey.current) itemsIn(menuRef.current)[0]?.focus({ preventScroll: true }); }, [open]);
  return {
    rootRef,
    menuRef,
    /** Call from the button's click: a key's click has no detail, a pointer's counts its presses. */
    noteClick: (e: MouseEvent) => { byKey.current = e.detail === 0; },
    /** Call before the menu closes, while it is still on the page. */
    giveBackFocus: () => {
      if (menuRef.current?.contains(document.activeElement)) rootRef.current?.querySelector('button')?.focus({ preventScroll: true });
    },
  };
}
