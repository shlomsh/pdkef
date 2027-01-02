import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../test/support/beaconRecorder.ts';
import RatingPrompt, { resetRatingPromptForTests } from './RatingPrompt.tsx';
import ReviewWindow, { MOOD_MS } from './ReviewWindow.tsx';
import { englishShellMessages } from './shellMessages';

const KEY = 'cd'.repeat(16);

describe('changing your own vote on a later visit (PDK-143)', () => {
  let container: HTMLElement;
  let rec: BeaconRecorder;
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    resetRatingPromptForTests();
    setReportingEnabledForTests(true);
    rec = installBeaconRecorder();
    container = document.createElement('div');
    document.body.appendChild(container);
  });
  afterEach(() => {
    rec.restore();
    setReportingEnabledForTests(false);
    vi.useRealTimers();
    render(null, container);
    container.remove();
  });
  const vote = (stars: number, extra: Record<string, string> = {}) => {
    for (const [k, v] of Object.entries({ 'pdkef:my-stars': String(stars), 'pdkef:my-vote-key': KEY, 'pdkef:my-vote-tool': 'merge', ...extra })) localStorage.setItem(k, v);
  };
  const show = () => {
    act(() => render(<RatingPrompt tool="compress" downloaded />, container));
    act(() => { vi.advanceTimersByTime(1500); });
  };
  const button = (re: RegExp) => [...container.querySelectorAll('button')].find((b) => re.test(b.textContent ?? '') || re.test(b.getAttribute('aria-label') ?? ''));
  const events = async () => (await rec.bodies()) as { name: string; properties: Record<string, unknown> }[];
  const filled = () => container.querySelectorAll('[role="note"] svg[data-filled]').length;

  it('a legacy rated browser (no key) sees no link', () => {
    localStorage.setItem('pdkef:my-stars', '2');
    show();
    expect(container.querySelector('[role="note"]')).not.toBeNull();
    expect(button(/change|show my words/i)).toBeUndefined();
  });

  it('two stars with a key: Change, pick 5 sends one change and shows the five-star thanks, then the line has no Change', async () => {
    vote(2);
    show();
    expect(filled()).toBe(2);
    act(() => button(/^Change$/)!.click());
    const dialog = container.querySelector('dialog')!;
    expect(dialog.querySelectorAll('button[data-filled="true"]')).toHaveLength(2);
    act(() => button(/^2 stars$/)!.click());
    expect(rec.calls).toHaveLength(0);
    act(() => button(/^5 stars$/)!.click());
    expect(await events()).toEqual([{ name: 'tool_rating_change', properties: { tool: 'merge', key: KEY, stars: 5 } }]);
    expect(localStorage.getItem('pdkef:my-stars')).toBe('5');
    expect(container.textContent).toContain('Thank you, that really helps.');
    act(() => button(/^done$/i)!.click());
    expect(container.querySelector('dialog')).toBeNull();
    expect(filled()).toBe(5);
    expect(button(/^Change$/)).toBeUndefined();
  });

  it('a lower pick gets the low thanks, with no reason step', async () => {
    vote(4);
    show();
    act(() => button(/^Change$/)!.click());
    act(() => button(/^1 star$/)!.click());
    expect((await events())[0].properties).toEqual({ tool: 'merge', key: KEY, stars: 1 });
    expect(container.querySelector('textarea')).toBeNull();
    expect(container.textContent).toContain("Thank you for telling me. I'll use it to make PDkef better.");
  });

  it('Not now leaves without sending', () => {
    vote(3);
    show();
    act(() => button(/^Change$/)!.click());
    act(() => button(/not now/i)!.click());
    expect(container.querySelector('dialog')).toBeNull();
    expect(rec.calls).toHaveLength(0);
    expect(filled()).toBe(3);
  });

  it('five stars with words kept: Show my words sends share, says so, and a reload shows no link', async () => {
    vote(5, { 'pdkef:my-words-kept': '1' });
    show();
    expect(button(/^Change$/)).toBeUndefined();
    act(() => button(/^Show my words$/)!.click());
    expect(await events()).toEqual([{ name: 'tool_rating_change', properties: { tool: 'merge', key: KEY, share: true } }]);
    expect(container.querySelector('[role="note"]')!.textContent).toContain(englishShellMessages.ratingWordsNowShown);
    expect(button(/^Show my words$/)).toBeUndefined();
    expect(localStorage.getItem('pdkef:my-words-kept')).toBeNull();
    act(() => render(null, container));
    resetRatingPromptForTests();
    show();
    expect(button(/show my words/i)).toBeUndefined();
    expect(container.textContent).not.toContain(englishShellMessages.ratingWordsNowShown);
  });

  it('shows words that were sent from another tool than the vote under the tool they came from', async () => {
    vote(5, { 'pdkef:my-words-kept': 'redact' });
    show();
    act(() => button(/^Show my words$/)!.click());
    expect(await events()).toEqual([{ name: 'tool_rating_change', properties: { tool: 'redact', key: KEY, share: true } }]);
  });

  it('five stars with no kept words shows no link', () => {
    vote(5);
    show();
    expect(button(/change|show my words/i)).toBeUndefined();
  });

  it('a first vote carries a stored key, reused by the next vote and the words', async () => {
    act(() => render(<RatingPrompt tool="merge" downloaded review={ReviewWindow} />, container));
    act(() => { vi.advanceTimersByTime(1500); });
    act(() => button(/^5 stars$/)!.click());
    act(() => { vi.advanceTimersByTime(MOOD_MS); });
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea')!;
    act(() => { textarea.value = 'Handy'; textarea.dispatchEvent(new Event('input', { bubbles: true })); });
    act(() => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    act(() => button(/^Send$/)!.click());
    const key = localStorage.getItem('pdkef:my-vote-key')!;
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(localStorage.getItem('pdkef:my-vote-tool')).toBe('merge');
    expect(localStorage.getItem('pdkef:my-words-kept')).toBe('merge');
    const sent = (await events()).filter((e) => e.name !== 'rating_asked'); // the vote and the words, not the ask
    expect(sent.map((e) => e.name)).toEqual(['tool_rating', 'tool_rating_comment']);
    expect(sent.map((e) => e.properties.key)).toEqual([key, key]);
  });

  it('when a change cannot be sent (offline), it says so and changes nothing on the device', () => {
    vote(2, { 'pdkef:my-words-kept': '1' });
    show();
    act(() => button(/^Change$/)!.click());
    setReportingEnabledForTests(false);
    act(() => button(/^5 stars$/)!.click());
    expect(englishShellMessages.ratingChangeFailed).toMatch(/\S/);
    expect(container.querySelector('dialog [role="alert"]')?.textContent).toBe(englishShellMessages.ratingChangeFailed);
    expect(localStorage.getItem('pdkef:my-stars')).toBe('2');
  });

  it('when Show my words cannot be sent, it says so and keeps the link', () => {
    vote(5, { 'pdkef:my-words-kept': '1' });
    show();
    setReportingEnabledForTests(false);
    act(() => button(/^Show my words$/)!.click());
    expect(englishShellMessages.ratingChangeFailed).toMatch(/\S/);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(englishShellMessages.ratingChangeFailed);
    expect(button(/^Show my words$/)).toBeDefined();
  });
});
