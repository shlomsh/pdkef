import { useState } from 'preact/hooks';
import { hasComments } from '../lib/print/printMenu.ts';
import { usePrint } from './usePrint.ts';

/** The workspace's print: the sheets (usePrint) and the menu hung under full screen's Print button. */
export function useWorkspacePrint({ workspaceRef, printLabel, ...source }: Parameters<typeof usePrint>[0] & {
  workspaceRef: { current: HTMLDivElement | null };
  /** The capsule's Print button is found by its name. */
  printLabel: string;
}) {
  const print = usePrint(source);
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ top: number; left: number; right: number } | undefined>();
  // The menu opens 8 px under the capsule's own Print button, start edges aligned.
  const openUnderButton = () => {
    const button = workspaceRef.current?.querySelector('[role="toolbar"]')?.querySelector(`button[aria-label="${printLabel}"]`);
    const rect = button?.getBoundingClientRect();
    setAnchor(rect ? { top: rect.bottom + 8, left: rect.left, right: rect.right } : undefined);
    setOpen(true);
  };
  return {
    sheets: print.sheets,
    withComments: hasComments(source.elements),
    // With no comment there is one way to print, so Print prints; the menu is only for a choice.
    printNow: () => print.print('none'),
    openUnderButton,
    setOpen,
    menu: { anchor, open, onChoose: print.print, onClose: () => setOpen(false) },
  };
}
