import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../test/support/beaconRecorder.ts';
import RatingPrompt, { resetRatingPromptForTests } from './RatingPrompt.tsx';
import ReviewWindow from './ReviewWindow.tsx';
import { englishShellMessages, hebrewShellMessages } from './shellMessages';

const KEY = 'ab'.repeat(16);

describe('RatingModal: changing a vote, and the thanks for five', () => {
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

  it('gives the initial focus to the heading, not to a star, with the stars given filled in and pressed', () => {
    openChange();
    const heading = dialog()!.querySelector('#rating-modal-title')!;
    expect(heading.hasAttribute('autofocus')).toBe(true);
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(dialog()!.querySelector('button[autofocus]')).toBeNull();
    expect(dialog()!.querySelectorAll('button[data-filled]')).toHaveLength(3);
    expect([1, 2, 3, 4, 5].map((n) => star(n).getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true', 'false', 'false']);
  });

  it('Escape (the dialog cancel event) closes it and sends nothing', async () => {
    openChange();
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
});
