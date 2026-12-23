// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import DraftRetentionHint from './DraftRetentionHint.tsx';

describe('DraftRetentionHint', () => {
  let container: HTMLDivElement;
  let outside: HTMLButtonElement;

  beforeEach(async () => {
    container = document.createElement('div');
    outside = document.createElement('button');
    document.body.append(container, outside);
    await act(async () => { render(<DraftRetentionHint label="Kept for 28 days" />, container); });
  });

  afterEach(() => {
    act(() => render(null, container));
    document.body.replaceChildren();
  });

  const icon = () => container.querySelector<HTMLSpanElement>('[aria-describedby]')!;

  // A press that leaves focus where it is, as one does on a box or on Peek, which cancel touchstart.
  const press = (target: Element) => target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));

  it('gives up focus on a press elsewhere, even one that is stopped on its way', () => {
    outside.addEventListener('pointerdown', (e) => e.stopPropagation());
    icon().focus();
    expect(document.activeElement).toBe(icon());
    press(outside);
    expect(document.activeElement).not.toBe(icon());
  });

  it('keeps focus on a press on itself', () => {
    icon().focus();
    press(icon().querySelector('svg')!);
    expect(document.activeElement).toBe(icon());
  });

  it('stops listening for presses once unmounted', () => {
    const removed = icon();
    removed.focus();
    act(() => render(null, container));
    // Put the removed icon back and focus it without its own focus handler running:
    // a listener left behind would then blur it.
    const keep = document.createElement('div');
    keep.addEventListener('focus', (e) => e.stopImmediatePropagation(), { capture: true });
    keep.append(removed);
    document.body.append(keep);
    removed.focus();
    expect(document.activeElement).toBe(removed);
    press(outside);
    expect(document.activeElement).toBe(removed);
  });
});
