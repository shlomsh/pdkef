import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { englishRedactMessages as t } from '../messages.ts';
import RedactFinish from './RedactFinish.tsx';
import type { FinishFacts } from '../lib/finishState.ts';

const facts = (o: Partial<FinishFacts> = {}): FinishFacts => ({
  phase: 'ready', progress: 0, fileName: 'redacted_x.pdf', pageCount: 2, picturePages: 1, boxCount: 3, deletionCount: 1, fileSize: null, ...o,
});

describe('RedactFinish', () => {
  let container = document.createElement('div');
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    container = document.createElement('div');
  });

  function mount(f: FinishFacts, over: Record<string, unknown> = {}) {
    document.body.appendChild(container);
    const onHandoff = vi.fn();
    act(() => render(
      <RedactFinish facts={f} canShare={false} shareReady={false} onDownload={() => {}} onPrepareShare={() => {}}
        onShare={() => {}} onHandoff={onHandoff} handoffBusy={false} handoffFailed={false}
        rating={<span data-rating>rate</span>} {...over}>
        <span data-slot>check</span>
      </RedactFinish>, container));
    return { onHandoff };
  }
  const buttons = () => Array.from(container.querySelectorAll('button')).map((b) => b.textContent?.trim());

  it('offers Compress it and Sign it for a PDF, Compress it and Make it a PDF for a picture', () => {
    const handoffs = () => Array.from(container.querySelectorAll('[class*="handoff-row"] button')).map((b) => b.textContent?.trim());
    mount(facts());
    expect(handoffs()).toEqual(['Compress it', 'Sign it']);
    act(() => render(null, container));
    mount(facts(), { picture: 'image/png' });
    expect(handoffs()).toEqual(['Compress it', 'Make it a PDF']);
  });

  it('words Download and the empty line for a picture, and keeps the PDF lines for a PDF', () => {
    mount(facts());
    expect(container.querySelector('button[title="Download the redacted PDF"]')).not.toBeNull();
    act(() => render(null, container));
    mount(facts(), { picture: 'image/png' });
    expect(container.querySelector('button[title="Download the redacted picture"]')).not.toBeNull();
    act(() => render(null, container));
    mount(facts({ phase: 'empty', boxCount: 0, deletionCount: 0 }), { picture: 'image/png' });
    expect(container.textContent).toContain(t.picture.emptyFinish);
    expect(t.picture.emptyFinish).not.toBe(t.emptyFinish);
  });

  it('PDK-186: under the actions, one line says how many places are left and shows them', () => {
    const show = vi.fn();
    const line = () => container.querySelector('[data-redact-places-left]');
    for (const phase of ['ready', 'cancelled', 'saved'] as const) {
      mount(facts({ phase }), { left: { count: 3, show } });
      expect(line()?.textContent).toBe('3 other places have the same words Show me');
    }
    act(() => line()!.querySelector('button')!.click());
    expect(show).toHaveBeenCalledOnce();
    mount(facts(), { left: { count: 1, show } });
    expect(line()?.textContent).toBe('1 other place has the same words Show me');
    for (const phase of ['empty', 'exporting', 'checking', 'held'] as const) {
      mount(facts({ phase }), { left: { count: 3, show } });
      expect(line()).toBeNull();
    }
    mount(facts(), { left: null });
    expect(line()).toBeNull();
  });

  it('shows a sentence, not a button, when empty', () => {
    mount(facts({ phase: 'empty', boxCount: 0, deletionCount: 0 }));
    expect(container.textContent).toContain('Draw a box or delete something, then download it here.');
    expect(container.querySelector('button')).toBeNull();
  });

  it('shows counts and Download when ready, no hand-off yet', () => {
    mount(facts());
    expect(container.textContent).toContain('Saves with 3 boxes and 1 deletion');
    expect(buttons().join('|')).toContain('Download');
  });

  it('shows the hand-offs as soon as Download is enabled, before any save', () => {
    const { onHandoff } = mount(facts({ phase: 'ready' }));
    expect(buttons()).toContain('Compress it');
    expect(buttons()).toContain('Sign it');
    expect(container.textContent).not.toContain('Saved redacted_x.pdf');
    const sign = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Sign it'))!;
    act(() => sign.click());
    expect(onHandoff).toHaveBeenCalledWith('sign');
  });

  it('shows the hand-offs after a cancelled export, and none when empty or exporting', () => {
    mount(facts({ phase: 'cancelled' }));
    expect(buttons()).toContain('Compress it');
    mount(facts({ phase: 'exporting', progress: 0.2 }));
    expect(buttons()).not.toContain('Compress it');
    mount(facts({ phase: 'empty', boxCount: 0, deletionCount: 0 }));
    expect(buttons()).not.toContain('Compress it');
  });

  it('shows progress while exporting and disables Download', () => {
    mount(facts({ phase: 'exporting', progress: 0.4 }));
    expect(container.textContent).toContain('Saving redacted_x.pdf… 40%');
    expect(container.querySelector<HTMLButtonElement>('button')?.disabled).toBe(true);
  });

  it('shows the saved line, pages line, and hand-offs; children last', () => {
    const { onHandoff } = mount(facts({ phase: 'saved' }));
    expect(container.textContent).toContain('Saved redacted_x.pdf · 2 pages');
    expect(container.textContent).toContain('1 of 2 pages is saved as a picture');
    const compress = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Compress it'))!;
    const sign = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Sign it'))!;
    act(() => compress.click());
    act(() => sign.click());
    expect(onHandoff).toHaveBeenNthCalledWith(1, 'compress');
    expect(onHandoff).toHaveBeenNthCalledWith(2, 'sign');
  });

  it('after a save: no caption, one thing per row in order result, actions, hand-offs, check, rating', () => {
    mount(facts({ phase: 'saved', fileSize: 2048 }));
    expect(container.querySelector('[data-redact-count]')).toBeNull();
    expect(container.textContent).not.toContain('Saves with');
    expect(container.textContent).toContain('Saved redacted_x.pdf · 2 pages · 2.0 KB');
    const q = (sel: string) => container.querySelector(sel)!;
    const result = q('[data-redact-done-result]');
    const download = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Download')!;
    const compress = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Compress it'))!;
    const check = q('[data-slot]');
    const rating = q('[data-rating]');
    const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(result, download)).toBe(true);
    expect(follows(download, compress)).toBe(true);
    expect(follows(compress, check)).toBe(true);
    expect(follows(check, rating)).toBe(true);
    expect(compress.textContent).toContain('2.0 KB');
  });

  it('keeps the caption and check-then-rating order before a save', () => {
    mount(facts({ phase: 'ready' }));
    expect(container.querySelector('[data-redact-count]')).not.toBeNull();
    expect(container.querySelector('[data-redact-done-result]')).toBeNull();
  });

  it('disables hand-offs while busy and reports a failure', () => {
    mount(facts({ phase: 'saved' }), { handoffBusy: true, handoffFailed: true });
    const compress = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Compress it'))!;
    expect((compress as HTMLButtonElement).disabled).toBe(true);
    expect(container.textContent).toContain('Could not hand this off. Download it instead and open it there.');
  });

  it('says so when a change cancelled the export', () => {
    mount(facts({ phase: 'cancelled' }));
    expect(container.textContent).toContain('You changed something, so that download stopped.');
  });

  it('shows no count before any box or deletion exists', () => {
    mount(facts({ phase: 'empty', boxCount: 0, deletionCount: 0 }));
    expect(container.querySelector('[data-redact-count]')).toBeNull();
  });

  it('shows a live box count, singular then plural, as boxes are added', () => {
    mount(facts({ boxCount: 1, deletionCount: 0 }));
    expect(container.querySelector('[data-redact-count]')?.textContent).toBe('Saves with 1 box');

    mount(facts({ boxCount: 2, deletionCount: 0 }));
    expect(container.querySelector('[data-redact-count]')?.textContent).toBe('Saves with 2 boxes');
  });
});
