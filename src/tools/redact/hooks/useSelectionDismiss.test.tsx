import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RedactAction } from '../state/redactState.ts';
import useSelectionDismiss from './useSelectionDismiss.ts';

let host: HTMLDivElement;
let actions: RedactAction[];

function Harness({ selected }: { selected: string | null }) {
  useSelectionDismiss({ activeStyle: null, activeBoxId: null, selectedBoxId: selected, noteOpen: false, dispatch: (action) => actions.push(action) });
  return null;
}

const escape = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  actions = [];
  act(() => render(<Harness selected={null} />, host));
});
afterEach(() => {
  act(() => render(null, host));
  host.remove();
});

describe('Escape', () => {
  it('does nothing with nothing to let go of', () => {
    escape();
    expect(actions).toEqual([]);
  });

  it('lets go of a box selected a moment ago, before that render\'s effects have run', () => {
    render(<Harness selected="box-1" />, host);
    escape();
    expect(actions).toEqual([{ type: 'ESCAPED' }]);
  });
});
