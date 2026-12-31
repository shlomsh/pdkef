/**
 * How much work each part of a save is, so one bar can cover making the copy and checking it at a steady pace. The
 * figures are shares of the time one covered page takes, measured on 30 pages with 210 blurs (2026-12-29). Pure.
 */

/** What a save is working on right now, as the person is told it. Pages and boxes count from 1. */
export type SaveDetail =
  | { step: 'open' }
  | { step: 'delete'; page: number }
  | { step: 'cover'; page: number; box: number; boxes: number }
  /** A page with no box, in a file saved as pictures only. */
  | { step: 'draw'; page: number; pages: number }
  | { step: 'write' }
  | { step: 'check'; page?: number; pages?: number };

export type OnSaveProgress = (fraction: number, detail?: SaveDetail) => void;

type Marked = { type: string; pageIndex: number };

const COVERED_PAGE = 1;
const BLUR = 0.12;
const SOLID = 0.01;
const DELETED_PAGE = 0.2;
const WRITTEN_PAGE = 0.05;

/** The check: reading a page of the original, reading one of the copy, looking at a page's solid boxes, and matching at the end. */
export const CHECK_WORK = { original: 0.05, saved: 0.3, solid: 0.3, end: 0.5 };

export const isBlur = ({ type }: { type: string }) => type === 'blur' || type === 'blurStroke';

export const pagesOf = (elements: readonly Marked[]) => new Set(elements.map((el) => el.pageIndex)).size;

/** Turning pages into pictures with these boxes in them. */
export const boxWork = (blurred: boolean) => (blurred ? BLUR : SOLID);
export const pageWork = COVERED_PAGE;

export const deleteWork = (deletions: readonly Marked[]) => pagesOf(deletions) * DELETED_PAGE;

/** `drawn`: pages turned into pictures. */
export const drawWork = (boxes: readonly Marked[], drawn = pagesOf(boxes)) =>
  drawn * COVERED_PAGE + boxes.reduce((sum, box) => sum + boxWork(isBlur(box)), 0);

export const writeWork = (pages: number) => pages * WRITTEN_PAGE;

export const checkWork = ({ original, saved, solid }: { original: number; saved: number; solid: number }) =>
  original * CHECK_WORK.original + saved * CHECK_WORK.saved + solid * CHECK_WORK.solid + CHECK_WORK.end;

/** The share of the whole save that making the copy takes; the check of it has the rest. A picture is not checked. */
export function makingShare({ elements, undrawn = elements, pages, pictures, picture }: {
  elements: readonly Marked[];
  /** The ones on pages that have to be drawn: all of them, unless an earlier save's pictures are used again (PDK-301). */
  undrawn?: readonly Marked[];
  pages: number; pictures: boolean; picture: boolean;
}): number {
  if (picture) return 1;
  const deletions = elements.filter((el) => el.type === 'delete');
  const boxes = elements.filter((el) => el.type !== 'delete');
  const making = deleteWork(deletions) + drawWork(undrawn.filter((el) => el.type !== 'delete'), pictures ? pages : undefined) + writeWork(pages);
  const checking = checkWork({ original: pages, saved: pages, solid: pagesOf(boxes.filter((box) => !isBlur(box))) });
  return making / (making + checking);
}
