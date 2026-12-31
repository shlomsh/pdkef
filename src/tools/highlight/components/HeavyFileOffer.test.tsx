import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HeavyFileOffer from './HeavyFileOffer.tsx';

let container: HTMLElement | null = null;
afterEach(() => {
  if (container) { act(() => render(null, container!)); container.remove(); container = null; }
});

type Props = Parameters<typeof HeavyFileOffer>[0];
function mount(over: Partial<Props> = {}) {
  container = document.createElement('div');
  document.body.appendChild(container);
  const props: Props = { verdict: 'compress', pages: 200, busy: false, failed: false, onAccept: vi.fn(), onKeepAsIs: vi.fn(), ...over };
  act(() => render(<HeavyFileOffer {...props} />, container!));
  const root = container.querySelector('[data-heavy-offer]') as HTMLElement;
  const buttons = () => [...root.querySelectorAll('button')] as HTMLButtonElement[];
  const rerender = (next: Partial<Props>) => act(() => render(<HeavyFileOffer {...props} {...next} />, container!));
  return { root, buttons, props, rerender };
}

describe('HeavyFileOffer', () => {
  it('offers both ways for a heavy scan', () => {
    const { root, buttons, props } = mount();
    expect(root.textContent).toContain('This is a heavy scan for this device.');
    expect(root.textContent).toContain('A lighter copy will scroll more smoothly. Splitting it into smaller parts can help too.');
    expect(buttons().map((b) => b.textContent)).toEqual(['Compress it', 'Split it', 'Keep as is']);
    act(() => buttons()[0].click());
    act(() => buttons()[1].click());
    act(() => buttons()[2].click());
    expect(vi.mocked(props.onAccept).mock.calls).toEqual([['compress'], ['split']]);
    expect(props.onKeepAsIs).toHaveBeenCalledTimes(1);
  });

  it('has no Split for one page', () => {
    const { root, buttons } = mount({ pages: 1 });
    expect(root.textContent).toContain('A lighter copy will scroll more smoothly.');
    expect(root.textContent).not.toContain('Splitting');
    expect(buttons().map((b) => b.textContent)).toEqual(['Compress it', 'Keep as is']);
  });

  it('offers Split alone for a heavy book', () => {
    const { root, buttons, props } = mount({ verdict: 'split' });
    expect(root.textContent).toContain('This is a heavy book for this device.');
    expect(root.textContent).toContain('Smaller parts will scroll more smoothly.');
    expect(buttons().map((b) => b.textContent)).toEqual(['Split it', 'Keep as is']);
    act(() => buttons()[0].click());
    expect(props.onAccept).toHaveBeenCalledWith('split');
  });

  it('shows the failed line in place of the detail', () => {
    const { root } = mount({ failed: 'error' });
    expect(root.textContent).toContain('That did not open. Please try again.');
    expect(root.textContent).not.toContain('A lighter copy');
  });

  it('names the tool that is not on the device', () => {
    const { root, buttons, rerender } = mount();
    act(() => buttons()[1].click());
    rerender({ failed: 'unavailable' });
    expect(root.textContent).toContain('Split is not saved on this device yet. Connect once and try again.');
  });

  it('marks the actions busy while keeping them focusable', () => {
    const { buttons } = mount({ busy: true });
    expect(buttons().map((b) => b.getAttribute('aria-disabled') === 'true')).toEqual([true, true, false]);
    expect(buttons()[0].disabled).toBe(false);
  });
});
