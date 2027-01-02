import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SortMenu from './SortMenu.tsx';

const OPTIONS = [
  { value: 'custom', label: 'Your order' },
  { value: 'nameAsc', label: 'Name A-Z' },
  { value: 'nameDesc', label: 'Name Z-A' },
];

describe('SortMenu', () => {
  let container: HTMLElement | null = null;

  afterEach(() => {
    if (container) {
      act(() => render(null, container as HTMLElement));
      container.remove();
      container = null;
    }
  });

  function mount(value = 'custom', onChange = vi.fn(), hideLabel = false) {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => {
      render(
        <SortMenu label="Order" ariaLabel="Sort images" value={value} options={OPTIONS} onChange={onChange} hideLabel={hideLabel} />,
        container as HTMLElement,
      );
    });
    return onChange;
  }

  it('shows the label and the selected option on the trigger', () => {
    mount('nameAsc');
    expect(container?.textContent).toContain('Order');
    const trigger = container?.querySelector('button[aria-haspopup="listbox"]') as HTMLButtonElement;
    expect(trigger.getAttribute('aria-label')).toBe('Sort images: Name A-Z');
  });

  it('hides the visible label when asked, keeping the aria-label', () => {
    mount('custom', vi.fn(), true);
    expect(container?.textContent).not.toContain('Order');
    expect(container?.querySelector('button[aria-label="Sort images: Your order"]')).toBeInstanceOf(HTMLElement);
  });

  const trigger = () => container?.querySelector('button[aria-haspopup="listbox"]') as HTMLButtonElement;
  const mountWith = (props: Partial<Parameters<typeof SortMenu>[0]>) => {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(
      <SortMenu label="Order" ariaLabel="Sort images" value="" options={OPTIONS} onChange={() => {}} {...props} />,
      container as HTMLElement,
    ));
  };

  it('says the placeholder while the value is no option, and ticks none', () => {
    mountWith({ placeholder: 'Custom order' });
    expect(trigger().textContent).toBe('Custom order');
    expect(trigger().getAttribute('aria-label')).toBe('Sort images: Custom order');
    act(() => trigger().click());
    expect(document.querySelectorAll('[role="option"][aria-selected="true"]')).toHaveLength(0);
  });

  it('shows the first option for an unknown value with no placeholder', () => {
    mountWith({});
    expect(trigger().textContent).toBe('Your order');
  });

  it('gives the hint as a tip while closed, and as part of the trigger name', () => {
    mountWith({ placeholder: 'Custom order', hint: 'Pages are mixed' });
    expect(trigger().getAttribute('data-tip')).toBe('Pages are mixed');
    expect(trigger().getAttribute('aria-label')).toBe('Sort images: Custom order. Pages are mixed');
    act(() => trigger().click());
    expect(trigger().hasAttribute('data-tip')).toBe(false);
  });

  it('marks only a separated option as set apart', () => {
    mountWith({ options: [{ value: 'group', label: 'Group', separated: true }, ...OPTIONS] });
    act(() => trigger().click());
    const marked = Array.from(document.querySelectorAll('[role="option"][data-separated]'));
    expect(marked.map((option) => option.getAttribute('data-value'))).toEqual(['group']);
  });

  it('opens a listbox and reports the chosen value', () => {
    const onChange = mount();
    const trigger = container?.querySelector('button[aria-haspopup="listbox"]') as HTMLButtonElement;
    act(() => trigger.click());
    const option = document.querySelector('[role="option"][data-value="nameDesc"]') as HTMLButtonElement;
    expect(option).not.toBeNull();
    act(() => option.click());
    expect(onChange).toHaveBeenCalledWith('nameDesc');
  });
});
