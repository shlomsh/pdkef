import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RedactDoneStrip from './RedactDoneStrip.tsx';
import type { FinishFacts } from '../lib/finishState.ts';

const facts = (o: Partial<FinishFacts> = {}): FinishFacts => ({
  phase: 'saved', progress: 1, fileName: 'redacted_x.pdf', pageCount: 2, picturePages: 2, boxCount: 3, deletionCount: 0,
  fileSize: 3 * 1024 * 1024, ...o,
});

describe('RedactDoneStrip', () => {
  let container = document.createElement('div');
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    container = document.createElement('div');
  });

  function mount(f: FinishFacts, over: Record<string, unknown> = {}) {
    document.body.appendChild(container);
    const onHandoff = vi.fn();
    const onClose = vi.fn();
    const onShowCheck = vi.fn();
    act(() => render(
      <RedactDoneStrip facts={f} handoffBusy={false} handoffFailed={false} onHandoff={onHandoff} onClose={onClose} onShowCheck={onShowCheck} {...over} />, container));
    return { onHandoff, onClose, onShowCheck };
  }
  const byText = (t: string) => Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(t))!;

  /** Each hand-off's own words, without the size note Compress carries. */
  const handoffLabels = () => Array.from(container.querySelectorAll('[class*="handoff-row"] button'))
    .map((b) => Array.from(b.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim());

  it('shows Compress it and Make it a PDF for a picture, Compress it and Sign it for a PDF', () => {
    mount(facts(), { picture: 'image/jpeg' });
    expect(handoffLabels()).toEqual(['Compress it', 'Make it a PDF']);
    act(() => render(null, container));
    mount(facts());
    expect(handoffLabels()).toEqual(['Compress it', 'Sign it']);
  });

  it('hands Make it a PDF to Image to PDF', () => {
    const { onHandoff } = mount(facts(), { picture: 'image/png' });
    act(() => byText('Make it a PDF').click());
    expect(onHandoff).toHaveBeenCalledWith('image-to-pdf');
  });

  it('is a labelled section with result, pictures line and the size on Compress', () => {
    mount(facts());
    const root = container.querySelector('[data-redact-done-strip]')!;
    expect(root.tagName).toBe('SECTION');
    expect(root.getAttribute('aria-label')).toBe('Your download');
    expect(root.textContent).toContain('Saved redacted_x.pdf · 2 pages · 3.1 MB');
    expect(root.textContent).toContain('Every page is saved as a picture, so nothing hides under a box.');
    expect(byText('Compress it').textContent).toContain('3.1 MB');
    expect(byText('Sign it').textContent).not.toContain('MB');
  });

  describe('what the check found (PDK-185)', () => {
    const lines = () => Array.from(container.querySelectorAll('[data-redact-done-result] p'), (p) => p.textContent);

    it('says it right under the Saved line, with a button that goes to the check', () => {
      const { onShowCheck } = mount(facts({ picturePages: 1 }), { result: { kind: 'look', text: '2 things to look at' } });
      expect(lines()).toEqual([expect.stringContaining('Saved redacted_x.pdf'), '2 things to look at', expect.stringContaining('1 of 2 pages')]);
      act(() => byText('Show me').click());
      expect(onShowCheck).toHaveBeenCalledTimes(1);
    });

    it.each(['clear', 'unchecked'] as const)('says a %s result with no button, since there is nothing listed to go to', (kind) => {
      mount(facts({ picturePages: 1 }), { result: { kind, text: 'What the check says.' } });
      expect(lines()[1]).toBe('What the check says.');
      expect(byText('Show me')).toBeUndefined();
    });

    it('leaves the picture line alone when there is no result', () => {
      mount(facts());
      expect(lines()).toHaveLength(2);
    });
  });

  it('hands off and closes', () => {
    const { onHandoff, onClose } = mount(facts());
    act(() => byText('Compress it').click());
    expect(onHandoff).toHaveBeenCalledWith('compress');
    const close = container.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!;
    act(() => close.click());
    expect(onClose).toHaveBeenCalled();
  });

  it('does not announce the saved line itself, the bottom row and the tool do', () => {
    mount(facts(), { result: { kind: 'look', text: '1 thing to look at' } });
    expect(container.querySelector('[data-redact-done-strip]')!.textContent).toContain('1 thing to look at');
    expect(container.querySelector('[data-redact-done-strip] :is([role="status"], [role="alert"], [aria-live])')).toBeNull();
  });

  it('reports a failed hand-off', () => {
    mount(facts(), { handoffFailed: true });
    expect(container.textContent).toContain('Could not hand this off. Download it instead and open it there.');
  });
});
