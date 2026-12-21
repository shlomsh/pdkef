import { render, type ComponentProps } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it, vi, afterEach } from 'vitest';
import RecentFiles, { retentionNotice } from './RecentFiles.tsx';
import { englishRecentFilesMessages } from './recentFilesMessages';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('RecentFiles', () => {
  let container: HTMLElement | null = null;

  afterEach(() => {
    if (container) {
      act(() => render(null, container!));
      container.remove();
      container = null;
    }
  });

  function mount(files: ComponentProps<typeof RecentFiles>["files"], props: Record<string, unknown> = {}) {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => {
      render(<RecentFiles files={files} {...props} />, container!);
    });
  }

  it('renders nothing for an empty list', () => {
    mount([]);
    expect(container!.querySelector('[data-home-recents]')).toBeNull();
  });

  const nameSpan = () => container!.querySelector('[data-home-recents] span[title]')!;

  it.each(['2025-invoice.pdf', 'דוח מס 2025 טופס 1301.pdf'])('on a left-to-right page keeps the extension on the right of %s', (fileName) => {
    mount([{ tool: 'sign', fileName, cacheId: 'sha256:a', savedAt: Date.now() }]);
    expect(nameSpan().getAttribute('dir')).toBe('ltr');
    expect(nameSpan().querySelector('bdi')!.textContent).toBe(fileName.slice(0, -4));
    expect(nameSpan().textContent).toBe(fileName);
    expect(nameSpan().getAttribute('title')).toBe(fileName);
  });

  it('on a right-to-left page lets the name pick its own direction', () => {
    document.documentElement.dir = 'rtl';
    try {
      mount([{ tool: 'sign', fileName: '2025-invoice.pdf', cacheId: 'sha256:a', savedAt: Date.now() }]);
      expect(nameSpan().getAttribute('dir')).toBe('auto');
      expect(nameSpan().querySelector('bdi')).toBeNull();
      expect(nameSpan().textContent).toBe('2025-invoice.pdf');
    } finally {
      document.documentElement.removeAttribute('dir');
    }
  });

  // The sample is in the server's HTML, which knows no page direction: the first client render must match it.
  it('renders the bundled sample the same on either page direction', () => {
    const files = [{ tool: 'sign', fileName: 'PDkef practice form.pdf', bundledSample: true }];
    mount(files);
    const server = container!.querySelector('span[title]')!.outerHTML;
    document.documentElement.dir = 'rtl';
    try {
      mount(files);
      expect(container!.querySelector('span[title]')!.outerHTML).toBe(server);
    } finally {
      document.documentElement.removeAttribute('dir');
    }
  });

  it('renders the bundled sample as a button, unaffected by the draft branch', () => {
    mount([{ tool: 'sign', fileName: 'PDkef practice form.pdf', bundledSample: true }]);
    const button = container!.querySelector('button[aria-label^="Open bundled sample PDF"]');
    expect(button).not.toBeNull();
    expect(button.textContent).toContain('Sign & Fill PDF');
  });

  it('names the tool from messages.toolTitles when the page has its own name for it, so /id/ shows Blur PDF', () => {
    const messages = { ...englishRecentFilesMessages, toolTitles: { redact: 'Blur PDF' } };
    mount([{ tool: 'redact', fileName: 'contoh.pdf', cacheId: 'sha256:r', savedAt: Date.now() }], { messages });
    const button = container!.querySelector('button[aria-label^="Open recent file"]');
    expect(button.textContent).toContain('Blur PDF');
    expect(button.textContent).not.toContain('Blur & Redact');
  });

  it('renders an ordinary cached file as a button that calls onOpenRecent', () => {
    const onOpenRecent = vi.fn();
    const file = { cacheId: 'sha256:x', tool: 'sign', fileName: 'contract.pdf', savedAt: Date.now() };
    mount([file], { onOpenRecent });
    const button = container!.querySelector('button[aria-label^="Open recent file"]');
    expect(button).not.toBeNull();
    button.click();
    expect(onOpenRecent).toHaveBeenCalledWith(file);
  });

  // MEM-01 folded Merge's entry into the same recency index every other
  // tool's work lives in, so a saved Merge set is an ordinary row here now,
  // not a special link - see this file's own comment on the button branch,
  // and openRecent in FileDropzone.tsx for how it resumes from the click.
  it('renders a saved merge set as the ordinary button, with its page count', () => {
    const onOpenRecent = vi.fn();
    const file = {
      cacheId: 'sha256:merge-set', tool: 'merge', fileName: 'invoice + 2 more',
      pageCount: 7, savedAt: Date.now() - 60_000,
    };
    mount([file], { onOpenRecent });

    expect(container!.querySelector('a')).toBeNull();
    const button = container!.querySelector('button[aria-label^="Open recent file"]');
    expect(button).not.toBeNull();
    expect(button.textContent).toContain('invoice + 2 more');
    expect(button.textContent).toContain('Merge PDF');
    expect(button.textContent).toContain('7 pages');
    button.click();
    expect(onOpenRecent).toHaveBeenCalledWith(file);
  });

  it('omits the page count line when a file has none', () => {
    mount([{ cacheId: 'sha256:x', tool: 'sign', fileName: 'a.pdf' }]);
    expect(container!.querySelector('button').textContent).not.toMatch(/page/);
  });

  // On /he/ (dir="rtl") the browser-locale "2 days ago" is an LTR string in
  // an RTL page, and the bidi algorithm renders it as "days ago 2" unless the
  // element carries its own base direction. <bdi> is dir="auto" by default.
  it('wraps the saved-at label in a <bdi> so it keeps its own direction on an RTL page', () => {
    mount([{ cacheId: 'sha256:x', tool: 'sign', fileName: 'a.pdf', savedAt: Date.now() - 2 * 86_400_000 }]);
    const bdi = container!.querySelector('button [class*="sub"] > bdi');
    expect(bdi).not.toBeNull();
    expect(bdi.textContent).toBe(new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-2, 'day'));
    expect(bdi.parentElement!.tagName).toBe('SPAN');
  });

  it('routes the "just now" fallback through the same <bdi> wrapper', () => {
    mount([{ cacheId: 'sha256:x', tool: 'sign', fileName: 'a.pdf', savedAt: Date.now() }],
      { messages: { ...englishRecentFilesMessages, heading: 'h', openSampleAriaLabel: 's {name}', openRecentAriaLabel: 'Open recent file, {name}', justNow: 'הרגע', pageCountOne: '1', pageCountOther: '{count}' } });
    const bdi = container!.querySelector('button [class*="sub"] > bdi');
    expect(bdi).not.toBeNull();
    expect(bdi.textContent).toBe('הרגע');
  });

  describe('retentionNotice', () => {
    const now = Date.now();

    it('returns the age-based message when the entry is within the expiry warning window', () => {
      const file = { cacheId: 'sha256:a', tool: 'sign', fileName: 'a.pdf', savedAt: now - 26 * DAY_MS };
      const notice = retentionNotice(file, 0, 3, englishRecentFilesMessages, now);
      expect(notice).toBe('Expires in 2 days');
    });

    it('returns the rank-based message only when total is 6 and index is the last (5)', () => {
      const file = { cacheId: 'sha256:b', tool: 'sign', fileName: 'b.pdf', savedAt: now - DAY_MS };
      expect(retentionNotice(file, 5, 6, englishRecentFilesMessages, now)).toBe('Oldest of 6 files');
      expect(retentionNotice(file, 4, 6, englishRecentFilesMessages, now)).toBe('');
      expect(retentionNotice(file, 5, 5, englishRecentFilesMessages, now)).toBe('');
    });

    it('prefers the age-based message when both conditions are true on the same entry', () => {
      const file = { cacheId: 'sha256:c', tool: 'sign', fileName: 'c.pdf', savedAt: now - 27 * DAY_MS };
      expect(retentionNotice(file, 5, 6, englishRecentFilesMessages, now)).toBe('Expires in 1 day');
    });

    it('returns "" when neither condition applies, so the caller falls back to formatSavedAt', () => {
      const file = { cacheId: 'sha256:d', tool: 'sign', fileName: 'd.pdf', savedAt: now - DAY_MS };
      expect(retentionNotice(file, 0, 6, englishRecentFilesMessages, now)).toBe('');
    });
  });

  it('keeps the same number of .sub elements per tile whether or not a retention notice is shown', () => {
    const now = Date.now();
    const soonToExpire = { cacheId: 'sha256:e', tool: 'sign', fileName: 'expiring.pdf', savedAt: now - 26 * DAY_MS };
    const ordinary = { cacheId: 'sha256:f', tool: 'sign', fileName: 'ordinary.pdf', savedAt: now - DAY_MS };
    mount([soonToExpire, ordinary]);
    const buttons = container!.querySelectorAll('button[aria-label^="Open recent file"]');
    expect(buttons).toHaveLength(2);
    const subCounts = Array.from(buttons).map((button) => button.querySelectorAll('[class*="sub"]').length);
    // Both tiles must carry the same sub-line count: the notice replaces text
    // in the existing slot, it never adds a new element.
    expect(subCounts[0]).toBe(subCounts[1]);
  });
  describe('removing recents (MEM-30)', () => {
    const now = Date.now();
    const a = { cacheId: 'sha256:a', tool: 'sign', fileName: 'a.pdf', savedAt: now };
    const b = { cacheId: 'sha256:b', tool: 'sign', fileName: 'b.pdf', savedAt: now };
    const sample = { tool: 'sign', fileName: 'PDkef practice form.pdf', bundledSample: true };
    const removeButtons = () => Array.from(container!.querySelectorAll<HTMLButtonElement>('button[aria-label^="Remove "]'));
    const dialogButton = (label: string) => Array.from(container!.querySelectorAll<HTMLButtonElement>('dialog button')).find((x) => x.textContent === label)!;

    it('puts a remove button beside each real tile, outside the open button, and none on the sample', () => {
      mount([a, b]);
      expect(removeButtons()).toHaveLength(2);
      expect(removeButtons()[0].getAttribute('aria-label')).toBe('Remove a.pdf from recent files');
      expect(removeButtons().every((x) => !x.closest('button[aria-label^="Open"]'))).toBe(true);
      expect(removeButtons().every((x) => x.parentElement!.tagName === 'LI')).toBe(true);
      mount([sample]);
      expect(removeButtons()).toHaveLength(0);
    });

    it('renders no dialog until a control is clicked, and the click does not open the file', () => {
      const onOpenRecent = vi.fn();
      mount([a, b], { onOpenRecent, onRemoveRecent: vi.fn() });
      expect(container!.querySelector('dialog')).toBeNull();
      act(() => removeButtons()[0].click());
      expect(container!.querySelector('dialog')).not.toBeNull();
      expect(container!.querySelector('dialog')!.textContent).toContain('a.pdf and any work on it will be gone from this device.');
      expect(onOpenRecent).not.toHaveBeenCalled();
    });

    it('Cancel calls nothing and closes the dialog; confirm calls onRemoveRecent with the file', () => {
      const onRemoveRecent = vi.fn();
      mount([a, b], { onRemoveRecent });
      act(() => removeButtons()[1].click());
      act(() => dialogButton('Cancel').click());
      expect(onRemoveRecent).not.toHaveBeenCalled();
      expect(container!.querySelector('dialog')).toBeNull();
      act(() => removeButtons()[1].click());
      act(() => dialogButton('Remove').click());
      expect(onRemoveRecent).toHaveBeenCalledWith(b);
      expect(container!.querySelector('dialog')).toBeNull();
    });

    it('offers no way to clear every file at once', () => {
      mount([a, b]);
      expect(container!.textContent).not.toContain('Clear');
    });

    it('disables remove while busy', () => {
      mount([a, b], { busy: true });
      expect(removeButtons().every((x) => x.disabled)).toBe(true);
    });
  });
});
