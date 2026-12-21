import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import type { VoteKey } from '#lib/telemetry/ratingSchema.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../test/support/beaconRecorder.ts';
import RatingModal from './RatingModal.tsx';
import RatingPrompt, { resetRatingPromptForTests } from './RatingPrompt.tsx';
import { hebrewShellMessages } from './shellMessages';

describe('RatingPrompt as a modal (merge, sign, highlight-pdf, redact, scan-to-pdf)', () => {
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
  const mount = (tool: 'merge' | 'compress' | 'scan-to-pdf' = 'merge', downloaded = true) =>
    act(() => render(<RatingPrompt tool={tool} downloaded={downloaded} />, container));
  const show = () => { mount(); act(() => { vi.advanceTimersByTime(1500); }); };
  const dialog = () => container.querySelector<HTMLDialogElement>('dialog');
  const button = (re: RegExp) => [...container.querySelectorAll('button')].find((b) => re.test(b.textContent ?? b.getAttribute('aria-label') ?? '') || re.test(b.getAttribute('aria-label') ?? ''));
  const star = (n: number) => button(new RegExp(`^${n} stars?$`))!;
  const type = (text: string) => {
    const box = container.querySelector<HTMLTextAreaElement>('textarea')!;
    act(() => { box.value = text; box.dispatchEvent(new Event('input', { bubbles: true })); });
  };
  const share = () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  // The vote key is covered in RatingChange.test.tsx; here the payloads are compared without it.
  const events = async () => ((await rec.bodies()) as { name: string; properties: Record<string, unknown> }[]).map(({ name, properties: { key: _key, ...properties } }) => ({ name, properties }));

  it('opens a modal dialog after the download delay, and not before', () => {
    mount();
    expect(dialog()).toBeNull();
    act(() => { vi.advanceTimersByTime(1500); });
    expect(dialog()?.open).toBe(true);
    expect(dialog()?.getAttribute('aria-labelledby')).toBeTruthy();
    expect(container.querySelectorAll('button[aria-label$="star"], button[aria-label$="stars"]')).toHaveLength(5);
  });

  it('gives the initial focus to the heading, not to star 1, also when changing a vote', () => {
    const check = () => {
      const heading = dialog()!.querySelector('#rating-modal-title')!;
      expect(heading.hasAttribute('autofocus')).toBe(true);
      expect(heading.getAttribute('tabindex')).toBe('-1');
      expect(dialog()!.querySelector('button[autofocus]')).toBeNull();
    };
    show();
    check();
    act(() => render(null, container));
    act(() => render(
      <RatingModal tool="merge" messages={hebrewShellMessages} storage={localStorage} githubUrl="" onShare={() => {}} shareState="idle" shareLink="" onClose={() => {}} change={{ tool: 'merge', key: 'k' as VoteKey, stars: 3 }} />,
      container,
    ));
    check();
    expect(dialog()!.querySelectorAll('button[data-filled]')).toHaveLength(3);
  });

  it('asks in the dialog on Scan too', () => {
    mount('scan-to-pdf');
    act(() => { vi.advanceTimersByTime(1500); });
    expect(dialog()?.open).toBe(true);
  });

  it('keeps the quiet inline row for a tool outside the five', () => {
    mount('compress');
    act(() => { vi.advanceTimersByTime(1500); });
    expect(dialog()).toBeNull();
    expect(container.querySelector('[role="group"]')).not.toBeNull();
  });

  it('Not now closes it, sends nothing, and the question does not come back', () => {
    show();
    act(() => button(/not now/i)!.click());
    expect(dialog()).toBeNull();
    expect(rec.calls).toHaveLength(0);
    expect(localStorage.getItem('pdkef:rated:merge')).toBeNull();
    expect(Number(localStorage.getItem('pdkef:rating-asked-at'))).toBeGreaterThan(0);
    act(() => { vi.advanceTimersByTime(60000); });
    expect(dialog()).toBeNull();
  });

  it('Escape (the dialog cancel event) closes it like Not now', () => {
    show();
    act(() => { dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })); });
    expect(dialog()).toBeNull();
    expect(rec.calls).toHaveLength(0);
  });

  it('five stars sends the rating at once and says thanks with share and star links', async () => {
    show();
    act(() => star(5).click());
    expect((await events()).map((e) => e.name)).toEqual(['tool_rating']);
    expect((await events())[0].properties).toEqual({ tool: 'merge', stars: 5 });
    expect(localStorage.getItem('pdkef:rated:merge')).not.toBeNull();
    expect(container.textContent).toMatch(/Share/);
    expect(container.querySelector('a[href="https://github.com/shlomsh/pdkef"]')).not.toBeNull();
    act(() => button(/^done$/i)!.click());
    expect(dialog()).toBeNull();
  });

  it('five stars thanks, in order: filled stars, thanks, the words question with hint and signature, then the quiet share line', () => {
    show();
    act(() => star(5).click());
    const body = container.querySelector('dialog')!;
    const given = body.querySelector('[role="img"]')!;
    expect(given.getAttribute('aria-label')).toBe('5 stars');
    expect(given.querySelectorAll('svg')).toHaveLength(5);
    const thanks = body.querySelector('[role="status"]')!;
    expect(thanks.textContent).toBe('Thank you, that really helps.');
    const words = body.querySelector('form')!;
    expect(words.textContent).toContain('What would you tell a friend about it?');
    expect(words.textContent).toContain("One line is plenty. It helps the next person know what it's like.");
    expect(words.querySelector('textarea')!.getAttribute('rows')).toBe('2');
    const sign = [...body.querySelectorAll('p')].find((p) => p.textContent?.includes('I read every one.'))!;
    expect(sign.querySelector('b')!.textContent).toBe('Shlomi');
    const quiet = [...body.querySelectorAll('div')].find((d) => d.textContent?.startsWith("Know someone who'd use it?"))!;
    expect(quiet.querySelector('a[href="https://github.com/shlomsh/pdkef"]')).not.toBeNull();
    const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(given, thanks)).toBe(true);
    expect(before(thanks, words)).toBe(true);
    expect(before(words, sign)).toBe(true);
    expect(before(sign, quiet)).toBe(true);
  });

  it('five stars thanks reads in Hebrew with the Hebrew strings', () => {
    act(() => render(<RatingPrompt tool="merge" downloaded messages={hebrewShellMessages} />, container));
    act(() => { vi.advanceTimersByTime(1500); });
    act(() => [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === hebrewShellMessages.ratingStarOther.replace('{count}', '5'))!.click());
    const text = container.textContent ?? '';
    expect(text).toContain('תודה רבה, זה עוזר מאוד.');
    expect(text).toContain('מה הייתם מספרים עליו לחבר?');
    expect(text).toContain('שורה אחת מספיקה. היא עוזרת למי שיגיע אחריכם לדעת איך זה.');
    expect(text).toContain('אני קורא כל אחת.');
    expect(text).toContain('שלומי');
    expect(text).toContain('מכירים מישהו שיוכל להשתמש בזה?');
  });

  it('a low rating thanks has no stars group, words box or share line', () => {
    show();
    act(() => star(2).click());
    type('The page order came out wrong');
    act(() => button(/^send$/i)!.click());
    expect(container.textContent).toContain("Thank you for telling me. I'll use it to make PDkef better.");
    expect(container.querySelector('dialog [role="img"]')).toBeNull();
    expect(container.textContent).not.toContain("Know someone who'd use it?");
    expect(container.textContent).not.toContain('What would you tell a friend');
  });

  const comments = async () => (await events()).filter((e) => e.name === 'tool_rating_comment');
  const SAVED = { tool: 'merge', stars: 5, comment: 'Saved my afternoon' };

  it('five stars may leave words: Send waits for some, and an unticked box asks once before anything goes (SEO-65)', async () => {
    show();
    act(() => star(5).click());
    expect((button(/^send$/i) as HTMLButtonElement).disabled).toBe(true);
    type('Saved my afternoon');
    expect(share().checked).toBe(false);
    act(() => button(/^send$/i)!.click());
    expect(await comments()).toEqual([]);
    expect(container.textContent).toContain('May PDkef show these words on the site, with your region and no name?');
    expect(button(/^send$/i)).toBeUndefined();
    expect(button(/^yes, show them$/i)).toBeDefined();
    expect(button(/^keep them private$/i)).toBeDefined();
  });

  it('Keep them private sends the words once, without the OK to show them', async () => {
    show();
    act(() => star(5).click());
    type('Saved my afternoon');
    act(() => button(/^send$/i)!.click());
    act(() => button(/^keep them private$/i)!.click());
    expect(await comments()).toEqual([{ name: 'tool_rating_comment', properties: SAVED }]);
    expect(container.querySelector('textarea')).toBeNull();
    expect(container.textContent).toContain('Got it, thank you.');
  });

  it('Yes, show them sends the words once, with the OK to show them', async () => {
    show();
    act(() => star(5).click());
    type('Saved my afternoon');
    act(() => button(/^send$/i)!.click());
    act(() => button(/^yes, show them$/i)!.click());
    expect(await comments()).toEqual([{ name: 'tool_rating_comment', properties: { ...SAVED, share: true } }]);
    expect(container.textContent).toContain('Got it, thank you.');
  });

  it('leaving at the question still sends the words, private, once', async () => {
    show();
    act(() => star(5).click());
    type('Saved my afternoon');
    act(() => button(/^send$/i)!.click());
    act(() => button(/^done$/i)!.click());
    expect(await comments()).toEqual([{ name: 'tool_rating_comment', properties: SAVED }]);
  });

  it('Escape at the question also sends the words, private, once', async () => {
    show();
    act(() => star(5).click());
    type('Saved my afternoon');
    act(() => button(/^send$/i)!.click());
    act(() => { dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })); });
    expect(await comments()).toEqual([{ name: 'tool_rating_comment', properties: SAVED }]);
  });

  it('an answer, then Done, sends the words only once', async () => {
    show();
    act(() => star(5).click());
    type('Saved my afternoon');
    act(() => button(/^send$/i)!.click());
    act(() => button(/^yes, show them$/i)!.click());
    act(() => button(/^done$/i)!.click());
    expect(await comments()).toEqual([{ name: 'tool_rating_comment', properties: { ...SAVED, share: true } }]);
  });

  it('the words cannot change while the question is open, and focus moves to the first answer', () => {
    show();
    act(() => star(5).click());
    type('Saved my afternoon');
    act(() => button(/^send$/i)!.click());
    expect(container.querySelector<HTMLTextAreaElement>('textarea')!.readOnly).toBe(true);
    expect(document.activeElement).toBe(button(/^yes, show them$/i));
  });

  it('a failed answer keeps the tick, a retry sends it, and leaving after a failure sends nothing more', async () => {
    show();
    act(() => star(5).click());
    type('Saved my afternoon');
    act(() => button(/^send$/i)!.click());
    rec.restore();
    rec = installBeaconRecorder({ returns: false });
    act(() => button(/^yes, show them$/i)!.click());
    expect(share().checked).toBe(true);
    expect(container.querySelector<HTMLTextAreaElement>('textarea')!.readOnly).toBe(false);
    rec.restore();
    rec = installBeaconRecorder();
    act(() => button(/^done$/i)!.click());
    expect(await comments()).toEqual([]);
  });

  it('a retry after a failed answer sends the OK it was given', async () => {
    show();
    act(() => star(5).click());
    type('Saved my afternoon');
    act(() => button(/^send$/i)!.click());
    rec.restore();
    rec = installBeaconRecorder({ returns: false });
    act(() => button(/^yes, show them$/i)!.click());
    rec.restore();
    rec = installBeaconRecorder();
    act(() => button(/^send$/i)!.click());
    expect(await comments()).toEqual([{ name: 'tool_rating_comment', properties: { ...SAVED, share: true } }]);
  });

  it('the question reads in Hebrew with the Hebrew strings', () => {
    const he = hebrewShellMessages;
    act(() => render(<RatingPrompt tool="merge" downloaded messages={he} />, container));
    act(() => { vi.advanceTimersByTime(1500); });
    act(() => [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === he.ratingStarOther.replace('{count}', '5'))!.click());
    type('חסך לי זמן');
    act(() => [...container.querySelectorAll('button')].find((b) => b.textContent === he.ratingCommentSend)!.click());
    const labels = [...container.querySelectorAll('button')].map((b) => b.textContent);
    expect(container.textContent).toContain(he.ratingWordsAsk);
    expect(labels).toContain(he.ratingWordsAskYes);
    expect(labels).toContain(he.ratingWordsAskNo);
  });

  it('five stars with the box ticked sends the OK to show the words at once, with no question', async () => {
    show();
    act(() => star(5).click());
    type('Saved my afternoon');
    act(() => share().click());
    act(() => button(/^send$/i)!.click());
    expect(await comments()).toEqual([{ name: 'tool_rating_comment', properties: { ...SAVED, share: true } }]);
    expect(button(/^yes, show them$/i)).toBeUndefined();
  });

  it('Done with words typed but not sent sends only the stars', async () => {
    show();
    act(() => star(5).click());
    type('Half a thought');
    act(() => button(/^done$/i)!.click());
    expect((await events()).map((e) => e.name)).toEqual(['tool_rating']);
  });

  it('five stars words that cannot go keep the text and say so', () => {
    show();
    act(() => star(5).click());
    type('Saved my afternoon');
    rec.restore();
    rec = installBeaconRecorder({ returns: false });
    act(() => button(/^send$/i)!.click());
    act(() => button(/^keep them private$/i)!.click());
    expect(rec.calls.length).toBeGreaterThan(0); // the send was tried, and refused
    expect(container.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('Saved my afternoon');
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(button(/^keep them private$/i)).toBeUndefined(); // asked once: the retry is a plain Send
    expect(button(/^send$/i)).toBeDefined();
  });

  it('a low rating points a bug to GitHub issues and an idea to Discussions, in a new tab', () => {
    show();
    act(() => star(2).click());
    const bug = container.querySelector<HTMLAnchorElement>('a[href="https://github.com/shlomsh/pdkef/issues/new?template=bug_report.md"]');
    const idea = container.querySelector<HTMLAnchorElement>('a[href="https://github.com/shlomsh/pdkef/discussions/categories/ideas"]');
    expect(bug?.textContent).toBe('Report a bug');
    expect(idea?.textContent).toBe('Suggest an idea');
    expect(bug?.target).toBe('_blank');
    expect(idea?.target).toBe('_blank');
  });

  it.each([1, 2, 3, 4])('%i stars asks what happened and sends nothing until there is a real reason', async (n) => {
    show();
    act(() => star(n).click());
    expect(rec.calls).toHaveLength(0);
    const send = button(/^send$/i) as HTMLButtonElement;
    expect(container.querySelector('textarea')).not.toBeNull();
    expect(send.disabled).toBe(true);
    type('   ');
    expect((button(/^send$/i) as HTMLButtonElement).disabled).toBe(true);
    type('Too short');
    expect((button(/^send$/i) as HTMLButtonElement).disabled).toBe(true);
    expect(container.textContent).toContain('A sentence or two is plenty');
    act(() => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(rec.calls).toHaveLength(0);
    type('The page order came out wrong');
    expect((button(/^send$/i) as HTMLButtonElement).disabled).toBe(false);
    act(() => button(/^send$/i)!.click());
    expect((await events()).map((e) => e.name).sort()).toEqual(['tool_rating', 'tool_rating_comment']);
    expect((await events()).find((e) => e.name === 'tool_rating')!.properties).toEqual({ tool: 'merge', stars: n });
    expect((await events()).find((e) => e.name === 'tool_rating_comment')!.properties).toEqual({ tool: 'merge', stars: n, comment: 'The page order came out wrong' });
    expect(localStorage.getItem('pdkef:rated:merge')).not.toBeNull();
    act(() => button(/^done$/i)!.click());
    expect(dialog()).toBeNull();
  });

  it.each([1, 4])('%i stars: a long reason that is not words sends nothing and says so, then a real one goes', async (n) => {
    show();
    act(() => star(n).click());
    type('asdfasdfasdfasdfasdfasdf');
    act(() => button(/^send$/i)!.click());
    expect(rec.calls).toHaveLength(0);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('meaningful feedback');
    expect(localStorage.getItem('pdkef:rated:merge')).toBeNull();
    type('The page order came out wrong');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    act(() => button(/^send$/i)!.click());
    expect((await events()).map((e) => e.name).sort()).toEqual(['tool_rating', 'tool_rating_comment']);
  });

  it('five stars: words that are not words get the hint, no question about showing them, and nothing sent', async () => {
    show();
    act(() => star(5).click());
    type('Hhhhhhh');
    act(() => button(/^send$/i)!.click());
    expect(await comments()).toEqual([]);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('meaningful feedback');
    expect(container.textContent).not.toContain('May PDkef show these words');
    type('Saved my afternoon');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    act(() => button(/^send$/i)!.click());
    expect(container.textContent).toContain('May PDkef show these words on the site');
  });

  it('the reason step keeps the five stars in view with the picked ones filled and pressed', () => {
    show();
    act(() => star(2).click());
    const stars = [1, 2, 3, 4, 5].map((n) => star(n));
    expect(stars).toHaveLength(5);
    expect(stars.map((b) => b.getAttribute('data-filled'))).toEqual(['true', 'true', null, null, null]);
    expect(stars.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false', 'false']);
  });

  it('changing to five stars on the reason step sends only the rating and shows the five-star thanks', async () => {
    show();
    act(() => star(1).click());
    type('I pressed one instead of five');
    act(() => star(5).click());
    expect(await events()).toEqual([{ name: 'tool_rating', properties: { tool: 'merge', stars: 5 } }]);
    expect(container.textContent).toContain('Thank you, that really helps.');
    expect(localStorage.getItem('pdkef:my-stars')).toBe('5');
  });

  it('changing to another low rating keeps the typed reason and sends it with the new stars', async () => {
    show();
    act(() => star(1).click());
    type('The page order came out wrong');
    act(() => star(3).click());
    expect(rec.calls).toHaveLength(0);
    expect(container.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('The page order came out wrong');
    act(() => button(/^send$/i)!.click());
    expect((await events()).find((e) => e.name === 'tool_rating')!.properties).toEqual({ tool: 'merge', stars: 3 });
    expect((await events()).find((e) => e.name === 'tool_rating_comment')!.properties).toEqual({ tool: 'merge', stars: 3, comment: 'The page order came out wrong' });
  });

  it('a low rating can still be walked away from: nothing is sent or remembered as rated', () => {
    show();
    act(() => star(2).click());
    type('half written');
    act(() => button(/not now/i)!.click());
    expect(dialog()).toBeNull();
    expect(rec.calls).toHaveLength(0);
    expect(localStorage.getItem('pdkef:rated:merge')).toBeNull();
  });

  it('a send that cannot go keeps the words and says so, and sends no rating', () => {
    show();
    act(() => star(3).click());
    type('It was slow on my phone today');
    rec.restore();
    rec = installBeaconRecorder({ returns: false });
    act(() => button(/^send$/i)!.click());
    expect(rec.calls.length).toBeGreaterThan(0); // the send was tried, and refused
    expect(container.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('It was slow on my phone today');
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(localStorage.getItem('pdkef:rated:merge')).toBeNull();
  });
});
