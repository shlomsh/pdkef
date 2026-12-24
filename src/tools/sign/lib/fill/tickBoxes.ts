/**
 * The tick boxes a form prints: which mark is in which box, and what a press on a box's keyboard stop
 * does (TickBox.tsx, PDK-122). Space, or a screen reader's own press, is a click on the stop itself; no
 * pointer can click it.
 */
import type { EditorElement } from '#editor/model/editorModel.ts';
import { DESIGN_BOX, markInkExtent } from '#editor/registry/markGlyphs.ts';
import type { SignToolAction } from '../../components/SignToolContext.tsx';
import type { FieldRegion } from '../combPlacement.ts';
import { boxKey, tickBoxKeyOf } from './fillDom.ts';
import { centreOf } from './fillTap.ts';
import type { PagePoint } from './fillTypes.ts';

/**
 * A detected checkbox is a real form field, not merely a spot on the page.
 *
 * Match its existing mark by the centre of the mark's ink rather than the
 * centre of its element box: a check's ink sits high within that box, and a
 * snapped x deliberately makes its box larger than the printed square. This
 * also makes a mark that was gently nudged but remains in its box removable.
 */
export function markIsInCheckbox(element: EditorElement, region: FieldRegion): boolean {
  if (element.type !== 'symbol' || element.pageIndex !== region.pageIndex) return false;
  const ink = markInkExtent(element.mark);
  const x = element.left + (ink.centerX / DESIGN_BOX) * element.width;
  const y = element.top + (ink.centerY / DESIGN_BOX) * element.height;
  return x >= region.left
    && x <= region.left + region.width
    && y >= region.top
    && y <= region.top + region.height;
}

interface TickBoxOptions<E extends Event> {
  enabled: boolean;
  checkboxes: FieldRegion[];
  elements: EditorElement[];
  dispatch: (action: SignToolAction) => void;
  /** Production's own tap path (handlePageClick), which toggles a mark in a detected box. */
  tapAt: (event: E, pageIndex: number, at: PagePoint, tool: 'symbol') => void;
}

export function tickBoxControls<E extends Event>({ enabled, checkboxes, elements, dispatch, tapAt }: TickBoxOptions<E>) {
  return {
    /** Runs a click on a stop as the toggle a tap makes. False for any other click. */
    toggle: (event: E): boolean => {
      const key = tickBoxKeyOf(event.target as Element | null);
      const region = key === null ? undefined : checkboxes.find((candidate) => boxKey(candidate) === key);
      if (!region) return false;
      tapAt(event, region.pageIndex, centreOf({ pageIndex: region.pageIndex, box: region }), 'symbol');
      // Focus stays on the box, and a selected tick's options bar would cover the fields around it.
      dispatch({ type: 'SET_ACTIVE_ELEMENT_ID', payload: null });
      return true;
    },
    isTicked: (region: FieldRegion) => elements.some((element) => markIsInCheckbox(element, region)),
    /** Tab reaches the element itself, so it passes over the element's bar while that is invisible. */
    barOffTab: (element: EditorElement) =>
      enabled && (element.type === 'text' || checkboxes.some((region) => markIsInCheckbox(element, region))),
  };
}
