import { render } from 'preact';
import { act } from 'preact/test-utils';
import { PDFDocument } from '@cantoo/pdf-lib';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderPdfThumbnails } from '#lib/pdf/thumbnails.js';
import PagePreviewDialog from './PagePreviewDialog.tsx';
import '../test/support/realPdfjs.ts';

// The real renderer paints the page of a real PDF; the spy only lets the test wait for each render to finish.
vi.mock('#lib/pdf/thumbnails.js', { spy: true });

const messages = { close: 'Close', previous: 'Previous page', next: 'Next page', loading: 'Rendering the page…' };
let target: { file: File; pageIndex: number; rotation: number; title: string; atStart: boolean; atEnd: boolean };
beforeAll(async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 5; i += 1) doc.addPage([200, 200]);
  const file = new File([await doc.save()], 'a.pdf', { type: 'application/pdf' });
  target = { file, pageIndex: 1, rotation: 0, title: 'Page 2 of 5', atStart: false, atEnd: false };
});

describe('shared PagePreviewDialog', () => {
  let container: HTMLElement | null = null;
  afterEach(async () => {
    act(() => render(null, container!));
    container!.remove();
    // Let the real renders finish (or abort) before the next test.
    await act(async () => { await Promise.allSettled(vi.mocked(renderPdfThumbnails).mock.results.map((r) => r.value)); });
    vi.mocked(renderPdfThumbnails).mockClear();
  });

  function mount(props: Record<string, unknown> = {}) {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(<PagePreviewDialog target={target} onClose={() => {}} onStep={() => {}} messages={messages} {...props} />, container!));
    return container.querySelector('dialog');
  }

  const labels = { rotateLeft: 'Rotate left', rotateRight: 'Rotate right', hide: 'Hide', show: 'Show', hideAria: 'Hide page 2', showAria: 'Show page 2', hiddenState: 'hidden' };
  const buttonByText = (dialog: Element, text: string) => Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === text) as HTMLButtonElement;

  it('renders the title and draws the page the target names', async () => {
    const dialog = mount();
    expect(dialog.textContent).toContain('Page 2 of 5');
    // The page the target names, and no other, is the one drawn.
    expect(renderPdfThumbnails).toHaveBeenCalledExactlyOnceWith(target.file, expect.any(Function), expect.objectContaining({ pageIndices: [1] }));
    await act(async () => { await vi.mocked(renderPdfThumbnails).mock.results[0].value; });
    expect(dialog.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/jpeg;base64,/);
  });

  it('shows Rotate left, Rotate right and Hide under the page, and each calls its handler', () => {
    const onRotate = vi.fn();
    const onToggleHidden = vi.fn();
    const dialog = mount({ actions: { hidden: false, onRotate, onToggleHidden, labels } });
    act(() => buttonByText(dialog, 'Rotate left').click());
    expect(onRotate).toHaveBeenLastCalledWith(-90);
    act(() => buttonByText(dialog, 'Rotate right').click());
    expect(onRotate).toHaveBeenLastCalledWith(90);
    const hide = buttonByText(dialog, 'Hide');
    expect(hide.getAttribute('aria-pressed')).toBe('false');
    expect(hide.getAttribute('aria-label')).toBe('Hide page 2');
    act(() => hide.click());
    expect(onToggleHidden).toHaveBeenCalledTimes(1);
    expect(dialog.querySelector('[data-skipped]')).toBeNull();
  });

  it('a hidden page reads Show, dims the stage and says so in the title, with no banner or footline', () => {
    const dialog = mount({ actions: { hidden: true, onRotate: () => {}, onToggleHidden: () => {}, labels } });
    const show = buttonByText(dialog, 'Show');
    expect(show.getAttribute('aria-pressed')).toBe('true');
    expect(show.getAttribute('aria-label')).toBe('Show page 2');
    expect(dialog.querySelector('[data-skipped]')).not.toBeNull();
    expect(dialog.querySelector('h3')!.textContent).toContain('hidden');
    expect(dialog.textContent).not.toContain('Include it again');
    expect(buttonByText(dialog, 'Hide')).toBeUndefined();
  });

  it('disables Previous at the start and steps by one with Next', () => {
    const onStep = vi.fn();
    const dialog = mount({ target: { ...target, atStart: true }, onStep });
    expect(dialog.querySelector<HTMLButtonElement>('button[aria-label="Previous page"]').disabled).toBe(true);
    act(() => dialog.querySelector('button[aria-label="Next page"]').click());
    expect(onStep).toHaveBeenCalledWith(1);
  });
});
