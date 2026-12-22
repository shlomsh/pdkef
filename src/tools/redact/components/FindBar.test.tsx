import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import FindBar, { type FindSummary } from './FindBar.tsx';

const base: FindSummary = { open: 3, covered: 0, position: 1, total: 3, pages: 1, reading: { done: 2, of: 20 }, failed: false, currentCovered: false, numPages: 20, pagesWithoutText: 0 };

describe('FindBar Cover all', () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  afterEach(() => act(() => render(null, container)));

  const mount = (summary: FindSummary, extra: { onRedactAll?: () => void; onClose?: () => void; onNext?: () => void } = {}) => {
    act(() => render(
      <FindBar
        term="jane" preset={null} onTermChange={() => {}} onPresetChange={() => {}} summary={summary}
        onPrev={() => {}} onNext={extra.onNext ?? (() => {})} redactStyle="blackout" onRedactStyleChange={() => {}}
        onRedactCurrent={() => {}} onRedactAll={extra.onRedactAll ?? (() => {})} onClose={extra.onClose ?? (() => {})}
      />,
      container,
    ));
  };
  const allButton = () => container.querySelector<HTMLButtonElement>('[data-redact-find-all]')!;

  it('queues while reading and delivers once every page is read', () => {
    const onRedactAll = vi.fn();
    mount(base, { onRedactAll });
    expect(allButton().textContent).toBe('Cover all');
    expect(container.textContent).toContain('Reading page 2 of 20');
    act(() => allButton().click());
    expect(onRedactAll).not.toHaveBeenCalled();
    mount({ ...base, reading: { done: 10, of: 20 }, open: 8 }, { onRedactAll });
    expect(onRedactAll).not.toHaveBeenCalled();
    mount({ ...base, reading: null, open: 20, total: 20 }, { onRedactAll });
    expect(onRedactAll).toHaveBeenCalledTimes(1);
    mount({ ...base, reading: null, open: 20, total: 20 }, { onRedactAll });
    expect(onRedactAll).toHaveBeenCalledTimes(1);
  });

  it('covers immediately when reading is already done', () => {
    const onRedactAll = vi.fn();
    mount({ ...base, reading: null }, { onRedactAll });
    expect(allButton().textContent).toBe('Cover all 3');
    act(() => allButton().click());
    expect(onRedactAll).toHaveBeenCalledTimes(1);
  });

  it('cancels a queued Cover all when Find closes', () => {
    const onRedactAll = vi.fn();
    const onClose = vi.fn();
    mount(base, { onRedactAll, onClose });
    act(() => allButton().click());
    const input = container.querySelector('[data-redact-find-input]')!;
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(onClose).toHaveBeenCalledTimes(1);
    mount({ ...base, reading: null, open: 20 }, { onRedactAll, onClose });
    expect(onRedactAll).not.toHaveBeenCalled();
  });

  it('an Enter that confirms an IME composition does not step to the next match', () => {
    const onNext = vi.fn();
    mount(base, { onNext });
    const input = container.querySelector('[data-redact-find-input]')!;
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })); });
    expect(onNext).not.toHaveBeenCalled();
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('keeps Escape from reaching window listeners', () => {
    const onWindow = vi.fn();
    window.addEventListener('keydown', onWindow);
    mount(base);
    const input = container.querySelector('[data-redact-find-input]')!;
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    window.removeEventListener('keydown', onWindow);
    expect(onWindow).not.toHaveBeenCalled();
  });
});

describe('FindBar on pages with no text (PDK-183)', () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  afterEach(() => act(() => render(null, container)));

  const status = (over: Partial<FindSummary>, preset: 'phone' | null = null) => {
    act(() => render(
      <FindBar
        term="name" preset={preset} onTermChange={() => {}} onPresetChange={() => {}}
        summary={{ ...base, reading: null, open: 0, total: 0, position: 0, pages: 0, numPages: 3, ...over }}
        onPrev={() => {}} onNext={() => {}} redactStyle="blackout" onRedactStyleChange={() => {}}
        onRedactCurrent={() => {}} onRedactAll={() => {}} onClose={() => {}}
      />,
      container,
    ));
    return container.querySelector('[data-redact-find-status]')!.textContent;
  };

  const wraps = () => container.querySelector('[data-redact-find-status-box]')!.className.includes('status-wrap');

  it('lets only the longer sentences wrap', () => {
    for (const pagesWithoutText of [1, 2, 3]) {
      status({ pagesWithoutText });
      expect(wraps()).toBe(true);
    }
    for (const over of [{}, { total: 3, position: 1, pagesWithoutText: 2 }, { reading: { done: 2, of: 3 }, pagesWithoutText: 2 }]) {
      status(over);
      expect(wraps()).toBe(false);
    }
  });

  it('says plain no matches when every page has text', () => {
    expect(status({})).toBe('No matches');
  });

  it('says there is nothing to search when no page has text', () => {
    expect(status({ pagesWithoutText: 3 })).toBe('No text to search in this file. Look it over by eye.');
    expect(status({ numPages: 1, pagesWithoutText: 1 })).toBe('No text to search in this file. Look it over by eye.');
  });

  it('counts one page without text', () => {
    expect(status({ pagesWithoutText: 1 })).toBe('No matches. 1 page has no text to search, so look it over by eye.');
  });

  it('counts several pages without text', () => {
    expect(status({ pagesWithoutText: 2 })).toBe('No matches. 2 pages have no text to search, so look them over by eye.');
  });

  it('never says there are none of a kind, only that none were spotted', () => {
    const sentence = 'None I could spot. Look it over by eye.';
    expect(status({}, 'phone')).toBe(sentence);
    expect(wraps()).toBe(true);
    // Naming only the pages without text would vouch for the others.
    expect(status({ pagesWithoutText: 2 }, 'phone')).toBe(sentence);
    expect(status({ pagesWithoutText: 3 }, 'phone')).toBe('No text to search in this file. Look it over by eye.');
    expect(status({ reading: { done: 2, of: 3 } }, 'phone')).toBe('Reading page 2 of 3');
    expect(wraps()).toBe(false);
  });

  it('keeps the reading status until every page is read', () => {
    expect(status({ reading: { done: 2, of: 3 }, pagesWithoutText: 2 })).toBe('Reading page 2 of 3');
  });

  it('changes nothing when there are matches', () => {
    expect(status({ total: 3, open: 3, position: 1, pages: 1, pagesWithoutText: 2 })).toBe('1 of 3');
  });
});
