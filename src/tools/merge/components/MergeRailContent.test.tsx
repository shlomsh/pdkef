import { createRef, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MergeRailContent from './MergeRailContent.tsx';
import railStyles from './MergeRail.module.css';
import { toEntry, type FileEntry } from '../lib/mergeModel.ts';
import { orderMenuOf } from '../lib/mergeView.ts';
import { englishMergeMessages } from '../messages.ts';
import { englishShellMessages } from '#shell/shellMessages.ts';

type RailProps = Parameters<typeof MergeRailContent>[0];

describe('MergeRailContent', () => {
  let container: HTMLElement;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
  });

  const entry = (name: string, extra: Partial<FileEntry> = {}): FileEntry => ({
    ...toEntry(new File(['x'], name, { type: 'application/pdf' })),
    pageCount: 2,
    ...extra,
  });
  const mount = (props: Partial<RailProps> = {}) => {
    act(() => render(
      <MergeRailContent
        entries={[entry('a.pdf'), entry('b.pdf')]}
        listRef={createRef<HTMLUListElement>()}
        canReorderFiles
        order={orderMenuOf([entry('a.pdf'), entry('b.pdf')], 'added', { mixed: false, grouped: true }, englishMergeMessages)}
        onRemove={() => {}}
        onRowKeyDown={() => {}}
        onRowClick={() => {}}
        onOrderChange={() => {}}
        onAdd={() => {}}
        onClear={() => {}}
        t={englishMergeMessages}
        sm={englishShellMessages}
        {...props}
      />,
      container,
    ));
  };
  const rows = () => Array.from(container.querySelectorAll('ul[aria-describedby="reorder-hint"] > li'));
  const quietButtons = () => Array.from(container.querySelectorAll('[data-quiet-row] button')) as HTMLButtonElement[];

  it('shows each file by name, in the rail class, with its page count', () => {
    mount({ entries: [entry('one.pdf', { pageCount: 3 })] });
    const name = container.querySelector('ul[aria-describedby="reorder-hint"] > li [data-file-name]') as HTMLElement;
    expect(railStyles['file-name']).toBeTruthy();
    expect(name.className).toContain(railStyles['file-name']);
    expect(name.textContent).toBe('one.pdf');
    expect(container.querySelector('[data-testid="file-pages"]')?.textContent).toBe('3');
  });

  it('reads out a locked file as protected, with no page count', () => {
    mount({ entries: [entry('a.pdf'), entry('locked.pdf', { error: 'encrypted', pageCount: null })] });
    const row = container.querySelector('ul[aria-describedby="reorder-hint"] > li[data-locked]') as HTMLElement;
    expect(row.querySelector('[data-file-name]')?.textContent).toBe('locked.pdf');
    expect(row.hasAttribute('data-error')).toBe(false);
    expect(row.querySelector('[data-testid="file-pages"]')?.textContent).toBe('This PDF is protected');
  });

  it('marks an unreadable file as an error row', () => {
    mount({ entries: [entry('a.pdf'), entry('broken.pdf', { error: 'unreadable', pageCount: null })] });
    expect(rows()[1].getAttribute('data-error')).toBe('unreadable');
    expect(rows()[1].hasAttribute('data-locked')).toBe(false);
  });

  it('marks a moved file as an error row that says it moved or changed', () => {
    mount({ entries: [entry('a.pdf'), entry('gone.pdf', { error: 'moved', pageCount: null })] });
    expect(rows()[1].getAttribute('data-error')).toBe('moved');
    expect(rows()[1].querySelector('[data-testid="file-pages"]')?.textContent).toBe('Moved or changed');
  });

  it('calls remove with that file id, and a click on the row selects it without removing', () => {
    const onRemove = vi.fn();
    const onRowClick = vi.fn();
    const files = [entry('a.pdf'), entry('b.pdf')];
    mount({ entries: files, onRemove, onRowClick });
    act(() => (rows()[1].querySelector('button[aria-label="Remove b.pdf"]') as HTMLButtonElement).click());
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith(files[1].id);
    expect(onRowClick).not.toHaveBeenCalled();
    act(() => (rows()[0] as HTMLElement).click());
    expect(onRowClick).toHaveBeenCalledWith(files[0].id);
  });

  it('offers a drag handle per file only while files can be reordered', () => {
    mount({ canReorderFiles: true });
    expect(container.querySelectorAll('ul[aria-describedby="reorder-hint"] > li [role="button"]')).toHaveLength(2);
    mount({ canReorderFiles: false });
    expect(container.querySelectorAll('ul[aria-describedby="reorder-hint"] > li [role="button"]')).toHaveLength(0);
  });

  it('sorts with the styled menu, Reverse as its own option', () => {
    const onOrderChange = vi.fn();
    mount({ onOrderChange });
    const trigger = container.querySelector('button[aria-haspopup="listbox"]') as HTMLButtonElement;
    act(() => trigger.click());
    const labels = Array.from(document.body.querySelectorAll('[role="option"]')).map((o) => o.textContent?.trim());
    expect(labels).toContain('Reversed');
    const reversed = Array.from(document.body.querySelectorAll('[role="option"]')).find((o) => o.textContent?.trim() === 'Reversed') as HTMLElement;
    act(() => reversed.click());
    expect(onOrderChange).toHaveBeenCalledTimes(1);
    expect(onOrderChange).toHaveBeenCalledWith('reversed');
  });

  it('counts the files at the head of the list, with the order menu only from two files on', () => {
    const head = () => container.querySelector('[data-list-head]') as HTMLElement;
    mount({ entries: [entry('a.pdf')], order: null });
    expect(head().textContent).toBe('1 file');
    expect(head().querySelector('button[aria-haspopup="listbox"]')).toBeNull();
    mount();
    expect(head().textContent).toContain('2 files');
    expect(head().querySelector('button[aria-haspopup="listbox"]')).not.toBeNull();
  });

  it('gives Add files and Clear all files an icon each and calls their handlers', () => {
    const onAdd = vi.fn();
    const onClear = vi.fn();
    mount({ onAdd, onClear });
    const [add, clear] = quietButtons();
    expect([add.textContent?.trim(), clear.textContent?.trim()]).toEqual(['Add files', 'Clear all files']);
    expect(add.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(clear.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    act(() => add.click());
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onClear).not.toHaveBeenCalled();
    act(() => clear.click());
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
