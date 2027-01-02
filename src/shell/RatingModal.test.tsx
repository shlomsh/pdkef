import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../test/support/beaconRecorder.ts';
import RatingPrompt, { resetRatingPromptForTests } from './RatingPrompt.tsx';
import ReviewWindow, { MOOD_MS } from './ReviewWindow.tsx';
import { englishShellMessages, hebrewShellMessages } from './shellMessages';

const KEY = 'ab'.repeat(16);

describe('RatingModal: the reason for a low rating, and the thanks for changing a vote to five', () => {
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
  const show = (messages = englishShellMessages) => {
    act(() => render(<RatingPrompt tool="merge" downloaded review={ReviewWindow} messages={messages} />, container));
    act(() => { vi.advanceTimersByTime(1500); });
  };
  const starIn = (messages: typeof englishShellMessages, n: number) => {
    const label = n === 1 ? messages.ratingStarOne : messages.ratingStarOther.replace('{count}', String(n));
    return [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label)!;
  };
  /** Stars picked in the review window, up to the moment the next step takes over. */
  const pickInWindow = (n: number, messages = englishShellMessages) => {
    show(messages);
    act(() => starIn(messages, n).click());
    act(() => { vi.advanceTimersByTime(MOOD_MS); });
  };
  /** Someone who gave three stars earlier opens Change on the quiet line. */
  const openChange = (messages = englishShellMessages) => {
    for (const [k, v] of [['my-stars', '3'], ['my-vote-key', KEY], ['my-vote-tool', 'merge']]) localStorage.setItem(`pdkef:${k}`, v);
    show(messages);
    act(() => [...container.querySelectorAll('button')].find((b) => b.textContent === messages.ratingChange)!.click());
  };
  const changeToFive = (messages = englishShellMessages) => {
    openChange(messages);
    act(() => starIn(messages, 5).click());
  };
  const dialog = () => container.querySelector<HTMLDialogElement>('dialog');
  const button = (re: RegExp) => [...container.querySelectorAll('button')].find((b) => re.test(b.textContent ?? b.getAttribute('aria-label') ?? '') || re.test(b.getAttribute('aria-label') ?? ''));
  const star = (n: number) => button(new RegExp(`^${n} stars?$`))!;
  const type = (text: string) => {
    const box = container.querySelector<HTMLTextAreaElement>('textarea')!;
    act(() => { box.value = text; box.dispatchEvent(new Event('input', { bubbles: true })); });
  };
  // The vote key is covered in RatingChange.test.tsx; here the payloads are compared without it.
  // What the person sent: the count of the ask itself (RatingPrompt.test.tsx) is left out.
  const events = async () => ((await rec.bodies()) as { name: string; properties: Record<string, unknown> }[]).filter((e) => e.name !== 'rating_asked').map(({ name, properties: { key: _key, ...properties } }) => ({ name, properties }));

  it.each([['the reason', () => pickInWindow(2), 2], ['changing a vote', () => openChange(), 3]] as const)('gives the initial focus to the heading, not to a star, with the stars given filled in: %s', (_, open, filled) => {
    open();
    const heading = dialog()!.querySelector('#rating-modal-title')!;
    expect(heading.hasAttribute('autofocus')).toBe(true);
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(dialog()!.querySelector('button[autofocus]')).toBeNull();
    expect(dialog()!.querySelectorAll('button[data-filled]')).toHaveLength(filled);
  });

  it.each([['the reason', () => pickInWindow(2)], ['changing a vote', () => openChange()]] as const)('Escape (the dialog cancel event) closes it and sends nothing: %s', async (_, open) => {
    open();
    act(() => { dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })); });
    expect(dialog()).toBeNull();
    expect(await events()).toHaveLength(0);
  });

  it('changing to five sends the change at once and says thanks with share and star links', async () => {
    changeToFive();
    expect(await events()).toEqual([{ name: 'tool_rating_change', properties: { tool: 'merge', stars: 5 } }]);
    expect(container.textContent).toMatch(/Share/);
    expect(container.querySelector('a[href="https://github.com/shlomsh/pdkef"]')).not.toBeNull();
    act(() => button(/^done$/i)!.click());
    expect(dialog()).toBeNull();
  });

  it('changing a vote puts the stars before the text, and Not now is a plain link beside no filled button', () => {
    openChange();
    const body = dialog()!;
    const intro = [...body.querySelectorAll('p')].find((p) => p.textContent?.startsWith('Stars help other people'))!;
    expect(Boolean(star(5).compareDocumentPosition(intro) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(button(/^not now$/i)!.className).not.toMatch(/primary|secondary/);
  });

  it('five stars thanks: the title says it, then the question over a paper note, the signature, the share line and Done', () => {
    changeToFive();
    const body = dialog()!;
    expect(body.querySelector('#rating-modal-title')!.textContent).toBe('Thank you, that really helps.');
    expect(document.activeElement).toBe(body.querySelector('#rating-modal-title'));
    expect(body.textContent).toContain('What would you tell a friend about it?');
    expect(body.textContent).toContain("One line is plenty. It helps the next person know what it's like.");
    const note = body.querySelector('[data-rating-note]')!;
    expect(note.querySelector('textarea')!.getAttribute('rows')).toBe('2');
    expect(note.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('5 stars');
    expect(note.querySelector('time')!.getAttribute('dateTime')).toBe(new Date().toISOString().slice(0, 10));
    expect(note.textContent).toContain('Merge PDF');
    expect(note.textContent).toContain('Your region and country');
    expect(body.textContent).toContain('I read every one.');
    expect(body.textContent).toContain('Shlomi');
    expect(body.querySelector('b, strong')).toBeNull(); // the name is a handwritten sign-off, never bold
    expect(body.textContent).toContain("Know someone who'd use it?");
    expect(body.querySelector('a[href="https://github.com/shlomsh/pdkef"]')).not.toBeNull();
    expect(button(/^done$/i)!.className).not.toMatch(/primary/);
    expect(button(/^send/i)).toBeUndefined(); // nothing to send yet, so nothing asks about it
  });

  it('five stars thanks reads in Hebrew with the Hebrew strings', () => {
    changeToFive(hebrewShellMessages);
    const text = container.textContent ?? '';
    expect(text).toContain('תודה רבה, זה עוזר מאוד.');
    expect(text).toContain('מה הייתם מספרים עליו לחבר?');
    expect(text).toContain('שורה אחת מספיקה. היא עוזרת למי שיגיע אחריכם לדעת איך זה.');
    expect(text).toContain('אני קורא אישית כל פידבק.');
    expect(text).toContain('שלומי');
    expect(text).toContain('מכירים מישהו שיוכל להשתמש בזה?');
  });

  it('a low rating thanks has no stars group, words box or share line', () => {
    pickInWindow(2);
    type('The page order came out wrong');
    act(() => button(/^send$/i)!.click());
    expect(container.textContent).toContain("Thank you for telling me. I'll use it to make PDkef better.");
    expect(container.querySelector('dialog [role="img"]')).toBeNull();
    expect(container.textContent).not.toContain("Know someone who'd use it?");
    expect(container.textContent).not.toContain('What would you tell a friend');
  });

  const comments = async () => (await events()).filter((e) => e.name === 'tool_rating_comment');
  const SAVED = { tool: 'merge', stars: 5, comment: 'Saved my afternoon' };

  const YES = /^send and show them$/i;
  const NO = /^send just to me$/i;
  const CLOSE = /^close without sending$/i;
  const ASK = 'May PDkef show these words on the site, with your region and no name?';

  it('typed words bring the one question and two equal answers in place of the share line and Done', async () => {
    changeToFive();
    expect(container.textContent).not.toContain(ASK);
    type('Saved my afternoon');
    expect(container.textContent).toContain(ASK);
    expect(button(YES)!.className).toBe(button(NO)!.className);
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    expect(document.activeElement).not.toBe(button(YES)); // no answer is preselected
    expect(button(CLOSE)).toBeDefined();
    expect(button(/^done$/i)).toBeUndefined(); // Done over unsent words lost them without a word
    expect(container.textContent).not.toContain("Know someone who'd use it?");
    expect(await comments()).toEqual([]);
    type('  ');
    expect(container.textContent).not.toContain(ASK);
    expect(container.querySelector('textarea')!.dir).toBe(''); // a stray space keeps the page's direction
    expect(button(/^done$/i)).toBeDefined();
  });

  it('Send just to me sends the words once, without the OK to show them, and says who reads them', async () => {
    changeToFive();
    type('Saved my afternoon');
    act(() => button(NO)!.click());
    expect(await comments()).toEqual([{ name: 'tool_rating_comment', properties: SAVED }]);
    expect(container.querySelector('textarea')).toBeNull();
    expect(container.querySelector('[role="status"]')!.textContent).toBe('Got it, thank you. Only I will read it.');
    expect(localStorage.getItem('pdkef:my-words-kept')).toBe('merge');
    act(() => button(/^done$/i)!.click());
    expect(await comments()).toHaveLength(1);
  });

  it('Send and show them sends the words once, with the OK to show them, and says where they may appear', async () => {
    changeToFive();
    type('Saved my afternoon');
    act(() => button(YES)!.click());
    expect(await comments()).toEqual([{ name: 'tool_rating_comment', properties: { ...SAVED, share: true } }]);
    expect(container.querySelector('[role="status"]')!.textContent).toBe('Thank you. Your words may now appear on the site, with your region and no name.');
    expect(localStorage.getItem('pdkef:my-words-kept')).toBeNull();
    expect(container.textContent).toContain("Know someone who'd use it?");
    act(() => button(/^done$/i)!.click());
    expect(await comments()).toHaveLength(1);
  });

  it('Close without sending and Escape both leave with only the stars sent', async () => {
    for (const leave of [
      () => button(CLOSE)!.click(),
      () => { dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })); },
    ]) {
      act(() => render(null, container));
      localStorage.clear();
      resetRatingPromptForTests();
      changeToFive();
      type('Half a thought');
      act(leave);
      expect(dialog()).toBeNull();
      expect(await comments()).toEqual([]);
    }
  });

  it('a press outside the dialog does not throw away unsent words, and closes it again once there are none', () => {
    changeToFive();
    type('Half a thought');
    act(() => dialog()!.click());
    expect(container.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('Half a thought');
    type('');
    act(() => dialog()!.click());
    expect(dialog()).toBeNull();
  });

  it('a press outside closes the dialog after the words were sent, but not the second half of a double press', () => {
    changeToFive();
    type('Saved my afternoon');
    act(() => button(NO)!.click());
    // The dialog shrinks around the closing line, so a double press on the answer ends outside it.
    act(() => dialog()!.click());
    expect(dialog()).not.toBeNull();
    act(() => { vi.advanceTimersByTime(500); });
    act(() => dialog()!.click());
    expect(dialog()).toBeNull();
  });

  it('words that cannot go keep the text and say so, and either answer can be tried again', async () => {
    changeToFive();
    type('Saved my afternoon');
    rec.restore();
    rec = installBeaconRecorder({ returns: false });
    act(() => button(YES)!.click());
    expect(rec.calls.length).toBeGreaterThan(0); // the send was tried, and refused
    expect(container.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('Saved my afternoon');
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    rec.restore();
    rec = installBeaconRecorder();
    act(() => button(NO)!.click());
    expect(await comments()).toEqual([{ name: 'tool_rating_comment', properties: SAVED }]);
  });

  it('the question reads in Hebrew with the Hebrew strings', () => {
    changeToFive(hebrewShellMessages);
    type('חסך לי זמן');
    const labels = [...container.querySelectorAll('button')].map((b) => b.textContent);
    expect(container.textContent).toContain('אפשר להציג את המילים האלה באתר, עם האזור שלכם ובלי שם?');
    expect(labels).toEqual(expect.arrayContaining(['לשלוח ולהציג', 'לשלוח רק אליי', 'סגירה בלי לשלוח']));
  });

  it('a low rating takes a bug to the private form over the rating, and an idea to Discussions in a new tab', () => {
    pickInWindow(2);
    type('It lost my page');
    act(() => button(/^Report a bug$/)!.click());
    expect(document.querySelector('#feedback-title')?.textContent).toBe('Help us make this right');
    act(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Not now' && b.closest('[aria-labelledby="feedback-title"]'))!.click());
    expect(document.querySelector('#feedback-title')).toBeNull();
    // Back where they were, with what they had written.
    expect(container.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('It lost my page');
    const idea = container.querySelector<HTMLAnchorElement>('a[href="https://github.com/shlomsh/pdkef/discussions/categories/ideas"]');
    expect(idea?.textContent).toBe('Suggest an idea');
    expect(idea?.target).toBe('_blank');
  });

  it.each([1, 2, 3, 4])('%i stars asks what happened and sends nothing until there is a real reason', async (n) => {
    pickInWindow(n);
    expect(await events()).toHaveLength(0);
    const send = button(/^send$/i) as HTMLButtonElement;
    expect(container.querySelector('textarea')).not.toBeNull();
    expect(send.disabled).toBe(true);
    type('   ');
    expect((button(/^send$/i) as HTMLButtonElement).disabled).toBe(true);
    type('Too short');
    expect((button(/^send$/i) as HTMLButtonElement).disabled).toBe(true);
    expect(container.textContent).toContain('A sentence or two is plenty');
    act(() => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(await events()).toHaveLength(0);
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
    pickInWindow(n);
    type('asdfasdfasdfasdfasdfasdf');
    act(() => button(/^send$/i)!.click());
    expect(await events()).toHaveLength(0);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('meaningful feedback');
    expect(localStorage.getItem('pdkef:rated:merge')).toBeNull();
    type('The page order came out wrong');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    act(() => button(/^send$/i)!.click());
    expect((await events()).map((e) => e.name).sort()).toEqual(['tool_rating', 'tool_rating_comment']);
  });

  it('five stars: words that are not words get the hint from either answer, and nothing is sent', async () => {
    changeToFive();
    for (const answer of [YES, NO]) {
      type('Hhhhhhh');
      expect(container.querySelector('[role="alert"]')).toBeNull();
      act(() => button(answer)!.click());
      expect(await comments()).toEqual([]);
      expect(container.querySelector('[role="alert"]')?.textContent).toContain('meaningful feedback');
    }
  });

  it('the reason reads in Hebrew with the Hebrew strings', () => {
    const he = hebrewShellMessages;
    pickInWindow(2, he);
    for (const line of [he.ratingExplainTitle, he.ratingExplainBody, he.ratingExplainHint, he.ratingHelpPrompt]) expect(dialog()!.textContent).toContain(line);
    expect([...dialog()!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(expect.arrayContaining([he.ratingNotNow, he.ratingBack, he.ratingCommentSend]));
  });

  it('the reason step keeps the five stars in view with the picked ones filled and pressed', () => {
    pickInWindow(2);
    const stars = [1, 2, 3, 4, 5].map((n) => star(n));
    expect(stars).toHaveLength(5);
    expect(stars.map((b) => b.getAttribute('data-filled'))).toEqual(['true', 'true', null, null, null]);
    expect(stars.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false', 'false']);
  });

  it('changing to five stars on the reason step sends only the rating and goes to the review window for the words', async () => {
    pickInWindow(1);
    type('I pressed one instead of five');
    act(() => star(5).click());
    expect(await events()).toEqual([{ name: 'tool_rating', properties: { tool: 'merge', stars: 5 } }]);
    expect(dialog()!.dataset.reviewStep).toBe('five');
    expect(localStorage.getItem('pdkef:my-stars')).toBe('5');
  });

  it('changing to another low rating keeps the typed reason and sends it with the new stars', async () => {
    pickInWindow(1);
    type('The page order came out wrong');
    act(() => star(3).click());
    expect(await events()).toHaveLength(0);
    expect(container.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('The page order came out wrong');
    act(() => button(/^send$/i)!.click());
    expect((await events()).find((e) => e.name === 'tool_rating')!.properties).toEqual({ tool: 'merge', stars: 3 });
    expect((await events()).find((e) => e.name === 'tool_rating_comment')!.properties).toEqual({ tool: 'merge', stars: 3, comment: 'The page order came out wrong' });
  });

  it('a low rating can still be walked away from: nothing is sent or remembered as rated', async () => {
    pickInWindow(2);
    type('half written');
    act(() => button(/not now/i)!.click());
    expect(dialog()).toBeNull();
    expect(await events()).toHaveLength(0);
    expect(localStorage.getItem('pdkef:rated:merge')).toBeNull();
  });

  it('a send that cannot go keeps the words and says so, and sends no rating', () => {
    pickInWindow(3);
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
