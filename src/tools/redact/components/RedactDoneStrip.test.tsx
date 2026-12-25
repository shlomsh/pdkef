import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { englishRedactMessages as t } from '../messages.ts';
import DoneStrip from '#shell/DoneStrip.tsx';
import RedactDoneStrip from './RedactDoneStrip.tsx';
import { SavedLead } from './RedactDone.tsx';
import type { FinishFacts } from '../lib/finishState.ts';

const facts = (o: Partial<FinishFacts> = {}): FinishFacts => ({
  phase: 'saved', progress: 1, fileName: 'redacted_x.pdf', pageCount: 2, boxCount: 3, deletionCount: 0,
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
    act(() => render(
      <RedactDoneStrip facts={f} handoffBusy={false} handoffFailed={false} onHandoff={onHandoff} onClose={onClose} {...over} />, container));
    return { onHandoff, onClose };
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

  it('opens the logo beside a saved file, and on no strip that has nothing saved', () => {
    mount(facts());
    expect(container.querySelectorAll('[data-opening-logo]')).toHaveLength(1);
    act(() => render(<DoneStrip label="Check" closeLabel="Close" onClose={() => {}}>Look first</DoneStrip>, container));
    expect(container.querySelector('[data-opening-logo]')).toBeNull();
  });

  it('hands Make it a PDF to Image to PDF', () => {
    const { onHandoff } = mount(facts(), { picture: 'image/png' });
    act(() => byText('Make it a PDF').click());
    expect(onHandoff).toHaveBeenCalledWith('image-to-pdf');
  });

  it('is a labelled section with the saved line and the size on Compress', () => {
    mount(facts());
    const root = container.querySelector('[data-redact-done-strip]')!;
    expect(root.tagName).toBe('SECTION');
    expect(root.getAttribute('aria-label')).toBe('Your download');
    expect(root.textContent).toContain('Saved redacted_x.pdf · 2 pages · 3.1 MB');
    expect(byText('Compress it').textContent).toContain('3.1 MB');
    expect(byText('Sign it').textContent).not.toContain('MB');
  });

  const lines = () => Array.from(container.querySelectorAll('p'), (p) => p.textContent);
  const savedLine = 'Saved redacted_x.pdf · 2 pages · 3.1 MB';

  it('says saved, what was cleaned if anything, then to look it over', () => {
    mount(facts());
    expect(lines()).toEqual([savedLine, t.finish.lookOver]);
    mount(facts({ cleaned: 'title' }));
    expect(lines()).toEqual([savedLine, t.finish.cleanedTitle, t.finish.lookOver]);
  });

  it.each(['failed', 'updated'] as const)('says the check %s in place of the look-it-over line', (unchecked) => {
    mount(facts({ unchecked }));
    expect(lines()).toEqual([savedLine, t.check[unchecked]]);
  });

  it('names what the check could not read, before the look-it-over line (PDK-251)', () => {
    mount(facts({ unread: { structure: true, unusedParts: false, coveredWords: [] } }));
    expect(lines()).toEqual([savedLine, `${t.check.unread.lead} ${t.check.unread.structure}`, t.finish.lookOver]);
  });

  it('SavedLead says it is on the device, then the same two lines', () => {
    document.body.appendChild(container);
    act(() => render(<SavedLead facts={facts({ cleaned: 'details' })} />, container));
    expect(lines()).toEqual(['Saved to your device', t.finish.cleanedDetails, t.finish.lookOver]);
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
    mount(facts());
    expect(container.querySelector('[data-redact-done-strip]')!.textContent).toContain(savedLine);
    expect(container.querySelector('[data-redact-done-strip] :is([role="status"], [role="alert"], [aria-live])')).toBeNull();
  });

  it('reports a failed hand-off', () => {
    mount(facts(), { handoffFailed: true });
    expect(container.textContent).toContain('Could not hand this off. Download it instead and open it there.');
  });
});
