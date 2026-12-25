import { render } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it } from 'vitest';
import { useKeyboardModality } from './useKeyboardModality.ts';

describe('useKeyboardModality', () => {
  it('is on after a key press, off after the next pointer press, and stops listening on unmount', () => {
    let ref = { current: false };
    function Probe() { ref = useKeyboardModality(); return null; }
    const host = document.createElement('div');
    act(() => render(<Probe />, host));
    expect(ref.current).toBe(false);
    window.dispatchEvent(new Event('keydown'));
    expect(ref.current).toBe(true);
    window.dispatchEvent(new Event('pointerdown'));
    expect(ref.current).toBe(false);
    act(() => render(null, host));
    window.dispatchEvent(new Event('keydown'));
    expect(ref.current).toBe(false);
  });
});
