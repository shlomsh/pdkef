import { describe, expect, it } from 'vitest';
import type { EditorElement } from '#editor/model/editorModel.ts';
import { placeMarkOnRegion } from '#editor/registry/mark.ts';
import type { SignToolAction } from '../../components/SignToolContext.tsx';
import type { FieldRegion } from '../combPlacement.ts';
import { boxKey } from './fillDom.ts';
import { TICK_BOX_ATTR } from './fillTypes.ts';
import { tickBoxControls } from './tickBoxes.ts';

const BOX: FieldRegion = { pageIndex: 1, left: 10, top: 20, width: 4, height: 2 };
const OTHER: FieldRegion = { pageIndex: 1, left: 10, top: 30, width: 4, height: 2 };

const markIn = (region: FieldRegion) => ({
  id: 'm', type: 'symbol', mark: 'check', pageIndex: region.pageIndex,
  ...placeMarkOnRegion(region, 'check', { pageWidthPoints: 600, pageHeightPoints: 800 }),
}) as EditorElement;
const element = (type: string) => ({ id: type, type, pageIndex: 1, left: 60, top: 60, width: 10, height: 5 }) as EditorElement;

/** A click whose target is the stop carrying `key`, or nothing of the kind. */
const clickOn = (key: string | null) => ({
  target: { closest: () => (key === null ? null : { getAttribute: (attr: string) => (attr === TICK_BOX_ATTR ? key : null) }) },
}) as unknown as Event;

function controls(elements: EditorElement[] = [], enabled = true) {
  const did: unknown[] = [];
  return {
    did,
    ...tickBoxControls({
      enabled, checkboxes: [BOX, OTHER], elements,
      dispatch: (action: SignToolAction) => { did.push(action); },
      tapAt: (_event, pageIndex, at, tool) => { did.push({ pageIndex, at, tool }); },
    }),
  };
}

describe('tickBoxControls (PDK-122)', () => {
  it('a click on a stop taps the centre of its box, then leaves nothing selected', () => {
    const { toggle, did } = controls();
    expect(toggle(clickOn(boxKey(BOX)))).toBe(true);
    expect(did).toEqual([
      { pageIndex: 1, at: { pageIndex: 1, x: 12, y: 21 }, tool: 'symbol' },
      { type: 'SET_ACTIVE_ELEMENT_ID', payload: null },
    ]);
  });

  it('any other click, or a box no longer on the form, is left alone', () => {
    const { toggle, did } = controls();
    expect(toggle(clickOn(null))).toBe(false);
    expect(toggle(clickOn('box:9:1.00:1.00'))).toBe(false);
    expect(did).toEqual([]);
  });

  it('a box is ticked by the mark in it, on its own page only', () => {
    const { isTicked } = controls([markIn(BOX)]);
    expect(isTicked(BOX)).toBe(true);
    expect(isTicked(OTHER)).toBe(false);
    expect(isTicked({ ...BOX, pageIndex: 0 })).toBe(false);
  });

  it('Tab passes over the bar of what it reaches itself, and of nothing else', () => {
    const { barOffTab } = controls();
    expect([element('text'), markIn(BOX), element('symbol'), element('signature')].map(barOffTab)).toEqual([true, true, false, false]);
    expect(controls([], false).barOffTab(element('text'))).toBe(false);
  });
});
