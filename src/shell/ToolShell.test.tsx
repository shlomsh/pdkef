import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ToolShell, { ToolShellContext } from './ToolShell.tsx';
// Asserts the chip state classes (saved/pending/error) and the flush modifier, and finds the icon, meta and note slots by class (no role, label or text marks them).
import { englishShellMessages } from './shellMessages';

/* BasePdfTool.test.tsx covers the default shell (thumbnail, actions). This is
   the editor variant Sign and Redact mount themselves. */
describe('ToolShell editor variant', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    act(() => render(null, container));
    container.remove();
  });

  const mount = (editor: boolean, extra: Record<string, unknown> = {}) => {
    const file = new File(['%PDF-1.4'], 'form.pdf', { type: 'application/pdf' });
    act(() => {
      render(
        <ToolShellContext.Provider
          value={{
            requestReplace: vi.fn(),
            requestClear: vi.fn(),
            fileLabel: 'form.pdf',
            fileMeta: '1 page · 12 KB',
            file,
            draftSaveState: 'saved',
          }}
        >
          <ToolShell editor={editor} status={<span data-status>hint</span>} {...extra}>
            <button type="button">tool</button>
          </ToolShell>
        </ToolShellContext.Provider>,
        container,
      );
    });
  };

  it('says work from a newer version is kept, quietly (PDK-195)', () => {
    act(() => {
      render(
        <ToolShellContext.Provider value={{ requestReplace: vi.fn(), requestClear: vi.fn(), fileLabel: 'form.pdf', draftSaveState: 'newer' }}>
          <ToolShell />
        </ToolShellContext.Provider>,
        container,
      );
    });
    const chip = container.querySelector('[data-draft-status="pending"]');
    // Short, because the file line never wraps; the reason opens from the info icon.
    expect(chip?.textContent).toBe(englishShellMessages.draftNewer + englishShellMessages.draftNewerInfo);
    expect(chip?.getAttribute('role')).toBeNull();
  });

  // /id/sign/ and /id/redact/ never set a label of their own, so the shell's catalogue names the field.
  it('labels the editable file name from the shell messages', () => {
    const file = new File(['%PDF-1.4'], 'form.pdf', { type: 'application/pdf' });
    const messages = { ...englishShellMessages, fileNameEditableLabel: 'Nama file, bisa diedit' };
    act(() => {
      render(
        <ToolShellContext.Provider
          value={{ requestReplace: vi.fn(), requestClear: vi.fn(), file, fileRename: { name: 'form', onRename: vi.fn() }, messages }}
        >
          <ToolShell editor status={<span />}><button type="button">tool</button></ToolShell>
        </ToolShellContext.Provider>,
        container,
      );
    });
    expect(container.querySelector('[aria-label="Nama file, bisa diedit"]')).not.toBeNull();
  });

  // Highlight's phone hint sits beside the name; only the editor shell honours it.
  it('adds the status-beside class only on the editor variant', () => {
    mount(true, { statusBeside: true });
    expect(container.querySelector('[class*="status-beside"]')).not.toBeNull();
    mount(true);
    expect(container.querySelector('[class*="status-beside"]')).toBeNull();
    mount(false, { statusBeside: true });
    expect(container.querySelector('[class*="status-beside"]')).toBeNull();
  });

  // Highlight's Feedback link: the tool's own item at the end of the file line, after the hint.
  it('puts the aside last in the identity row', () => {
    mount(true, { statusBeside: true, aside: <a href="#f" data-aside-link>Feedback</a> });
    const row = container.querySelector('[data-file-identity]')!;
    expect(row.lastElementChild?.querySelector('[data-aside-link]')).toBeInstanceOf(HTMLElement);
    mount(true);
    expect(container.querySelector('[data-shell-aside]')).toBeNull();
  });

  // The document is right under the card at full size; the 34px page-1 render
  // was what forced the phone identity into two lines, and cost a pdf.js
  // render Sign and Redact were only doing for it.
  it('renders no thumbnail, while the default shell still does', () => {
    mount(true);
    expect(container.querySelector('[data-file-icon]')).toBeNull();
    expect(container.querySelector('[title="form.pdf"]')!.textContent).toBe('form.pdf');
    expect(container.querySelector('[data-meta-text]')!.textContent).toBe('1 page · 12 KB');
    expect(container.querySelector('[data-draft-status="saved"]')).not.toBeNull();
    expect(container.querySelector('[data-status]')).not.toBeNull();

    mount(false);
    expect(container.querySelector('[data-file-icon]')).not.toBeNull();
  });

  // SIGN-06 follow-up: the unpersisted-storage line is a quiet line, never a
  // banner or a modal (docs/ux-design-guidelines.md §11) - same chip family
  // as 'saved'/'pending', not the danger styling 'error'/'conflict' use, and
  // it must never carry role="alert" the way those do.
  it('renders the unpersisted-storage line with the pending (quiet) styling, not the danger styling', () => {
    const file = new File(['%PDF-1.4'], 'form.pdf', { type: 'application/pdf' });
    act(() => {
      render(
        <ToolShellContext.Provider
          value={{
            requestReplace: vi.fn(),
            requestClear: vi.fn(),
            fileLabel: 'form.pdf',
            file,
            draftSaveState: 'unpersisted',
          }}
        >
          <ToolShell />
        </ToolShellContext.Provider>,
        container,
      );
    });

    const chip = container.querySelector('[data-draft-status="pending"]');
    expect(chip).not.toBeNull();
    // MEM-11: the retention hint rides along too (unpersisted is not error/conflict).
    expect(chip!.textContent).toBe(
      'Draft saved, but this browser might not keep it - download to be safe'
      + englishShellMessages.draftRetentionInfo,
    );
    expect(container.querySelector('[data-draft-status="error"]')).toBeNull();
    expect(chip!.getAttribute('role')).toBeNull();
  });

  // MEM-11: the retention tooltip rides along with a non-alarming draft
  // status ('saved' here) but never with the danger states.
  it('shows the retention tooltip next to a saved draft chip', () => {
    const file = new File(['%PDF-1.4'], 'form.pdf', { type: 'application/pdf' });
    act(() => {
      render(
        <ToolShellContext.Provider
          value={{
            requestReplace: vi.fn(),
            requestClear: vi.fn(),
            fileLabel: 'form.pdf',
            file,
            draftSaveState: 'saved',
          }}
        >
          <ToolShell />
        </ToolShellContext.Provider>,
        container,
      );
    });

    const trigger = container.querySelector('[tabindex="0"][aria-describedby]');
    expect(trigger).not.toBeNull();
    const tipId = trigger!.getAttribute('aria-describedby')!;
    const tooltip = container.querySelector(`#${tipId}`);
    expect(tooltip).not.toBeNull();
    expect(tooltip!.getAttribute('role')).toBe('tooltip');
    expect(tooltip!.textContent).toBe(englishShellMessages.draftRetentionInfo);
  });

  it('says what to do, not how long drafts are kept, for an error draft state (PDK-163)', () => {
    const file = new File(['%PDF-1.4'], 'form.pdf', { type: 'application/pdf' });
    act(() => {
      render(
        <ToolShellContext.Provider
          value={{
            requestReplace: vi.fn(),
            requestClear: vi.fn(),
            fileLabel: 'form.pdf',
            file,
            draftSaveState: 'error',
          }}
        >
          <ToolShell />
        </ToolShellContext.Provider>,
        container,
      );
    });

    expect(container.querySelector('[role="tooltip"]')?.textContent).toContain('Download your work before you close this tab');
  });
});

/* The loaded-file strip's two tool slots (docs/ux-design-guidelines.md §18). */
describe('ToolShell strip slots', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    act(() => render(null, container));
    container.remove();
  });

  const mount = (editor: boolean, extra: Record<string, unknown>) => {
    act(() => {
      render(
        <ToolShellContext.Provider
          value={{ requestReplace: vi.fn(), requestClear: vi.fn(), fileLabel: 'a.pdf', fileMeta: '2 pages · 5 KB', ...extra }}
        >
          <ToolShell editor={editor} />
        </ToolShellContext.Provider>,
        container,
      );
    });
  };

  it('renders a note from context inside the strip, and nothing when absent', () => {
    mount(false, { note: <span data-note-content>Smaller is possible</span> });
    const shell = container.querySelector('[data-tool-shell]')!;
    expect(shell.querySelector('[data-note] [data-note-content]')).not.toBeNull();

    mount(false, {});
    expect(container.querySelector('[data-note]')).toBeNull();
  });

  it('a flush strip drops the card chrome, for a strip that sits inside a rail', () => {
    act(() => {
      render(
        <ToolShellContext.Provider value={{ requestReplace: vi.fn(), requestClear: vi.fn(), fileLabel: 'a.pdf' }}>
          <ToolShell flush />
        </ToolShellContext.Provider>,
        container,
      );
    });
    expect(container.querySelector('[data-tool-shell]')!.hasAttribute('data-flush')).toBe(true);
    mount(false, {});
    expect(container.querySelector('[data-tool-shell]')!.hasAttribute('data-flush')).toBe(false);
  });

  it('renders metaExtra after the file meta, in the meta line', () => {
    mount(false, { metaExtra: <span data-extra>843 KB</span> });
    const meta = container.querySelector('[data-meta]')!;
    const text = meta.querySelector('[data-meta-text]')!;
    const extra = meta.querySelector('[data-extra]')!;
    expect(extra).not.toBeNull();
    expect(text.compareDocumentPosition(extra) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('leaves the editor variant without either slot', () => {
    mount(true, { note: <span>n</span>, metaExtra: <span data-extra>x</span> });
    expect(container.querySelector('[data-note]')).toBeNull();
    expect(container.querySelector('[data-extra]')).toBeNull();
  });
});
