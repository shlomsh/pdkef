import { getStickyToolShellRect, visibleViewportOrigin } from '#editor-ui/hooks/visualViewportClamp.ts';
import { movedBy } from '../marker/boardGlide.ts';
import { passageScroll } from './noteWriter.ts';

/** The pages, inside the board: useMarkGlide moves the board for a mark's panel, so the two moves never write over each other. */
export const findColumn = () => document.querySelector<HTMLElement>('[data-page-column]');

/** Where the passage is once the column is back in its place, client px. */
function atRest(passage: HTMLElement) {
  const at = passage.getBoundingClientRect();
  const column = findColumn();
  const { x, y } = column ? movedBy(column) : { x: 0, y: 0 };
  return { across: { start: at.left - x, end: at.right - x }, down: { start: at.top - y, end: at.bottom - y } };
}

/**
 * PDK-229: glides the page until the passage shows above `sheetTop`, client px. Never a scroll: with the keyboard up iOS answers
 * one by panning the whole screen, which carries fixed elements off and cuts the sheet's paper short (iOS 27 Simulator).
 */
export function glideToPassage(passage: HTMLElement | null, sheetTop: number) {
  const column = findColumn();
  if (!passage || !column) return;
  const { across, down } = atRest(passage);
  const viewport = window.visualViewport;
  const y = passageScroll(down, { start: viewport ? visibleViewportOrigin(viewport).top : 0, end: sheetTop });
  const x = passageScroll(across, { start: 0, end: window.innerWidth });
  column.style.translate = x || y ? `${-x}px ${-y}px` : '';
}

/** Lets the page glide back to where the person left it. */
export function glideBack() {
  const column = findColumn();
  if (column) column.style.translate = '';
}

/** Scrolls whatever holds the page (the window, or the board in full screen) until the passage shows above `paneTop`, client px. */
export function scrollToPassage(passage: HTMLElement | null, paneTop: number) {
  if (!passage) return;
  const fullscreen = passage.closest<HTMLElement>('[data-workspace][data-fullscreen]');
  // In full screen the workspace's own top padding is the capsule's room; else the tool card sticks to the top, wherever it is now.
  const covered = fullscreen ? parseFloat(getComputedStyle(fullscreen).paddingTop) || 0 : getStickyToolShellRect()?.height ?? 0;
  const { across, down } = atRest(passage);
  const top = passageScroll(down, { start: covered, end: paneTop });
  const left = passageScroll(across, { start: 0, end: window.innerWidth });
  if (top || left) (fullscreen ?? window).scrollBy({ top, left });
}
