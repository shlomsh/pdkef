import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MergePhoneControls from './MergePhoneControls.tsx';
import { englishMergeMessages } from '../messages.ts';
import { orderMenuOf } from '../lib/mergeView.ts';
import { toEntry } from '../lib/mergeModel.ts';
import { englishShellMessages } from '#shell/shellMessages.ts';

type ControlsProps = Parameters<typeof MergePhoneControls>[0];

const files = ['a.pdf', 'b.pdf'].map((name) => toEntry(new File(['x'], name)));
const menu = (mixed = false) => orderMenuOf(files, 'added', { mixed, grouped: !mixed }, englishMergeMessages);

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
        order={menu()}
        onOrderChange={() => {}}
        canUndo={false}
        canRedo={false}
        onUndo={() => {}}
        onRedo={() => {}}
        onClear={() => {}}
        onAdd={() => {}}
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
    if (el.querySelector('[aria-label="Undo last change"]')) return ['undo', 'redo'];
    if (el.getAttribute('aria-hidden') === 'true') return [];
    return [el.getAttribute('aria-label') ?? el.textContent?.trim()];
  });

  // Shlomi, 2026-12-17: one tool row, Sort at the start and Clear all at
  // the end. Add files sits between Redo and Clear all: as the chips' last
  // chip it scrolled out of sight with many files.
  it('lists Sort, Undo and Redo, Add files, then Clear all files', () => {
    expect(order(mount())).toEqual(['sort', 'undo', 'redo', 'Add files', 'Clear all files']);
  });

  it('offers no Sort with nothing to order, and keeps Clear all files at the end', () => {
    expect(order(mount({ order: null }))).toEqual(['undo', 'redo', 'Add files', 'Clear all files']);
  });

  it('says "Custom order" once pages are mixed, and offers to group them', () => {
    const onOrderChange = vi.fn();
    const controls = mount({ order: menu(true), onOrderChange });
    const trigger = controls.querySelector('button[aria-haspopup="listbox"]') as HTMLButtonElement;
    expect(trigger.textContent).toBe('Custom order');
    act(() => trigger.click());
    act(() => (document.querySelector('[role="option"][data-value="group"]') as HTMLButtonElement).click());
    expect(onOrderChange).toHaveBeenCalledWith('group');
  });

  it('shows Add files as an icon, named in full, and calls its handler', () => {
    const onAdd = vi.fn();
    const controls = mount({ onAdd });
    const add = controls.querySelector('button[aria-label="Add files"]') as HTMLButtonElement;
    expect(add.textContent).toBe('');
    expect(add.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    act(() => add.click());
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('draws Undo and Redo as arrows, named in words, and calls them', () => {
    const onUndo = vi.fn();
    const controls = mount({ canUndo: true, onUndo });
    const undo = controls.querySelector('button[aria-label="Undo last change"]') as HTMLButtonElement;
    const redo = controls.querySelector('button[aria-label="Redo last undone change"]') as HTMLButtonElement;
    expect(undo.textContent).toBe('');
    expect(undo.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(redo.disabled).toBe(true);
    act(() => undo.click());
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('gives Clear all files an icon and calls its handler', () => {
    const onClear = vi.fn();
    const controls = mount({ onClear });
    const clear = controls.querySelector('button[aria-label="Clear all files"]') as HTMLButtonElement;
    expect(clear.textContent).toBe('Clear all');
    expect(clear.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    act(() => clear.click());
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('carries no page-numbers checkbox', () => {
    expect(mount().querySelector('input[type="checkbox"]')).toBeNull();
  });
});
