import { render } from 'preact';
import { act } from 'preact/test-utils';
import { PDFDocument } from '@cantoo/pdf-lib';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { openThumbnailSource } from '#lib/pdf/thumbnails.js';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import type { DrawPage } from './pageGrid/useThumbnailSources.ts';
import { waitUntil } from '../test/support/waitUntil.ts';
import PagePreviewDialog from './PagePreviewDialog.tsx';
import '../test/support/realPdfjs.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

const messages = { close: 'Close', previous: 'Previous page', next: 'Next page', loading: 'Rendering the page…', failed: 'This page could not be shown.' };
let document5: Awaited<ReturnType<typeof openThumbnailSource>>;
let drawn: Promise<string>[] = [];
let askedFor: number[] = [];
/** Draws from one open document, as the grid does: the real pdf.js on a real PDF. */
const drawPage: DrawPage = (_entry, pageIndex, opts) => {
  askedFor.push(pageIndex);
  const page = document5.render(pageIndex, opts);
  drawn.push(page);
  return page;
};
let target: { source: { id: number; file: File; pageCount: number }; pageIndex: number; rotation: number; title: string; atStart: boolean; atEnd: boolean };
beforeAll(async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 5; i += 1) doc.addPage([200, 200]);
  const file = new File([await doc.save()], 'a.pdf', { type: 'application/pdf' });
  document5 = await openThumbnailSource(file);
  target = { source: { id: 1, file, pageCount: 5 }, pageIndex: 1, rotation: 0, title: 'Page 2 of 5', atStart: false, atEnd: false };
});
afterAll(() => document5.destroy());

describe('shared PagePreviewDialog', () => {
  let container: HTMLElement | null = null;
  afterEach(async () => {
    act(() => render(null, container!));
    container!.remove();
    // Let the real renders finish (or abort) before the next test.
    await act(async () => { await Promise.allSettled(drawn); });
    drawn = [];
    askedFor = [];
    vi.mocked(reportError).mockClear();
  });

  function mount(props: Record<string, unknown> = {}) {
    container = document.createElement('div');
    document.body.appendChild(container);
    update(props);
    return container.querySelector('dialog');
  }
  const update = (props: Record<string, unknown>) => act(() => render(<PagePreviewDialog target={target} drawPage={drawPage} onClose={() => {}} onStep={() => {}} messages={messages} {...props} />, container!));

  const labels = { rotateLeft: 'Rotate left', rotateRight: 'Rotate right', hide: 'Hide', show: 'Show', hideAria: 'Hide page 2', showAria: 'Show page 2', hiddenState: 'hidden' };
  const buttonByText = (dialog: Element, text: string) => Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === text) as HTMLButtonElement;

  it('renders the title and draws the page the target names', async () => {
    const dialog = mount();
    expect(dialog.textContent).toContain('Page 2 of 5');
    await waitUntil(() => dialog.querySelector('img') !== null);
    // The page the target names, and no other, is the one drawn.
    expect(askedFor).toEqual([1]);
    expect(dialog.querySelector('img')?.getAttribute('src')).toBe(await drawn[0]);
    expect(await drawn[0]).toMatch(/^data:image\/jpeg;base64,/);
    expect(dialog.querySelector('[role="alert"]')).toBeNull();
  });

  describe('a page that cannot be drawn (PDK-211)', () => {
    const missing = () => ({ ...target, pageIndex: 9 }); // a five-page file: pdf.js itself refuses page 10
    const message = () => container!.querySelector('[role="alert"]')?.textContent ?? null;

    it('says so in place of the page before it, reports it with the file\'s facts, and the next page shows again', async () => {
      const dialog = mount();
      await waitUntil(() => dialog.querySelector('img') !== null);
      update({ target: missing() });
      await waitUntil(() => message() !== null);
      expect(message()).toBe('This page could not be shown.');
      expect(dialog.querySelector('img')).toBeNull();
      expect(dialog.textContent).not.toContain('Rendering the page');
      expect(reportError).toHaveBeenCalledTimes(1);
      const [area, error, step] = vi.mocked(reportError).mock.calls[0];
      expect([area, step]).toEqual(['pdf_render', 'render_preview_page']);
      expect(diagnosisOf(error)).toMatchObject({ facts: { pages: '2_10' } });

      update({ target: { ...target, pageIndex: 2 } });
      expect(message()).toBeNull();
      await waitUntil(() => dialog.querySelector('img') !== null);
    });

    it('says and reports nothing when the person stepped on before it failed', async () => {
      const failing = Promise.withResolvers<string>();
      const late: DrawPage = (entry, pageIndex, opts) => (pageIndex === 9 ? failing.promise : drawPage(entry, pageIndex, opts));
      const dialog = mount({ target: missing(), drawPage: late });
      update({ target, drawPage: late });
      await act(async () => { failing.reject(new DOMException('gone', 'NotReadableError')); });
      await waitUntil(() => dialog.querySelector('img') !== null);
      expect(message()).toBeNull();
      expect(reportError).not.toHaveBeenCalled();
    });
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
