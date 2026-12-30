import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HeldCopy } from './RedactHold.tsx';

describe('the copy the check held back', () => {
  let container: HTMLElement;
  beforeEach(() => { container = document.body.appendChild(document.createElement('div')); });
  afterEach(() => { act(() => render(null, container)); container.remove(); });

  it('ends in a quiet way to the private form, which answers nothing (PDK-299)', () => {
    const answerHold = vi.fn();
    const held = { action: 'download', outcome: { results: [], unsolidPages: [0], structure: { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] } }, survived: [], fix: { counts: {}, pointAt: [], otherGaps: false } } as unknown as Parameters<typeof HeldCopy>[0]['held'];
    act(() => render(<HeldCopy held={held} exp={{ answerHold }} fixHeld={vi.fn()} followFix={vi.fn()} />, container));
    const buttons = [...container.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent).at(-1)).toBe('Does this look like a mistake? Tell the team');
    act(() => buttons.at(-1)!.click());
    expect(document.querySelector('dialog [aria-pressed="true"]')?.textContent).toBe('A problem');
    expect(answerHold).not.toHaveBeenCalled();
  });
});
