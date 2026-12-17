import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MergePhoneControls from './MergePhoneControls.tsx';
import { englishMergeMessages } from '../messages.ts';
import { sortOptionsOf } from '../lib/mergeView.ts';
import { englishShellMessages } from '#shell/shellMessages.ts';

type ControlsProps = Parameters<typeof MergePhoneControls>[0];

describe('MergePhoneControls', () => {
  let container: HTMLElement;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
  });

  const mount = (props: Partial<ControlsProps> = {}) => {
    act(() => render(
      <MergePhoneControls
        fileCount={2}
        rearranged={false}
        sortMode="added"
        sortOptions={sortOptionsOf(englishMergeMessages)}
        onSortChange={() => {}}
        onResetOrder={() => {}}
        onClear={() => {}}
        t={englishMergeMessages}
        sm={englishShellMessages}
        {...props}
      />,
      container,
    ));
    return container.querySelector('[data-merge-file-controls]') as HTMLElement;
  };
  // What each control is, in document order.
  const order = (controls: HTMLElement) => Array.from(controls.children).flatMap((el) => {
    if (el.querySelector('[aria-haspopup="listbox"]')) return ['sort'];
    if (el.hasAttribute('data-rearranged-note')) return ['reset-order'];
    if (el.getAttribute('aria-hidden') === 'true') return [];
    return [el.textContent?.trim()];
  });

  // Shlomi, 2026-12-17: one tool row, Sort at the start and Clear all at
  // the end; Add files moved to the chip row's last chip.
  it('lists Sort, then Clear all files', () => {
    expect(order(mount())).toEqual(['sort', 'Clear all files']);
  });

  it('keeps Sort and adds Reset order once pages were rearranged', () => {
    expect(order(mount({ rearranged: true }))).toEqual(['sort', 'Clear all files', 'reset-order']);
  });

  it('offers no Sort or Reset order for a single file, and keeps Clear all files at the end', () => {
    expect(order(mount({ fileCount: 1, rearranged: true }))).toEqual(['Clear all files']);
  });

  it('gives Clear all files an icon and calls its handler', () => {
    const onClear = vi.fn();
    const controls = mount({ onClear });
    const clear = Array.from(controls.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Clear all files') as HTMLButtonElement;
    expect(clear.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    act(() => clear.click());
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('calls Reset order and carries no page-numbers checkbox', () => {
    const onResetOrder = vi.fn();
    const controls = mount({ rearranged: true, onResetOrder });
    act(() => (controls.querySelector('[data-rearranged-note] button') as HTMLButtonElement).click());
    expect(onResetOrder).toHaveBeenCalledTimes(1);
    expect(controls.querySelector('input[type="checkbox"]')).toBeNull();
  });
});
