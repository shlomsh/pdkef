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
  // The vote key is covered in RatingChange.test.tsx; here the payloads are compared without it.
  // What the person sent: the count of the ask itself (RatingPrompt.test.tsx) is left out.
  const events = async () => ((await rec.bodies()) as { name: string; properties: Record<string, unknown> }[]).filter((e) => e.name !== 'rating_asked').map(({ name, properties: { key: _key, ...properties } }) => ({ name, properties }));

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

  describe('words of the tool above the question', () => {
    const wrapper = () => dialog()!.querySelector('[data-rating-lead]');
    const open = (lead?: string) => act(() => render(
      <RatingModal tool="redact" messages={hebrewShellMessages} storage={localStorage} githubUrl="" onShare={() => {}} shareState="idle" shareLink="" onClose={() => {}} lead={lead} />,
      container,
    ));
    const heStar = (n: number) => [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === hebrewShellMessages.ratingStarOther.replace('{count}', String(n)))!;

    it('shows them above the title and describes the dialog with them, the question still naming it', () => {
      open('Saved to your device.');
      expect(wrapper()!.textContent).toBe('Saved to your device.');
      expect(Boolean(wrapper()!.compareDocumentPosition(dialog()!.querySelector('#rating-modal-title')!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
      expect(dialog()!.getAttribute('aria-labelledby')).toBe('rating-modal-title');
      expect(wrapper()!.id).toBeTruthy();
      expect(dialog()!.getAttribute('aria-describedby')).toBe(wrapper()!.id);
    });

    it.each([2, 5])('are gone once %i stars are pressed', (n) => {
      open('Saved to your device.');
      expect(wrapper()).not.toBeNull();
      act(() => heStar(n).click());
      expect(wrapper()).toBeNull();
      expect(dialog()!.textContent).not.toContain('Saved to your device.');
      expect(dialog()!.hasAttribute('aria-describedby')).toBe(false);
    });

    it('leaves no wrapper and no description without them', () => {
      open();
      expect(wrapper()).toBeNull();
      expect(dialog()!.hasAttribute('aria-describedby')).toBe(false);
    });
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

  it('Not now closes it, sends nothing, and the question does not come back', async () => {
    show();
    act(() => button(/not now/i)!.click());
    expect(dialog()).toBeNull();
    expect(await events()).toHaveLength(0);
    expect(localStorage.getItem('pdkef:rated:merge')).toBeNull();
    expect(Number(localStorage.getItem('pdkef:rating-asked-at'))).toBeGreaterThan(0);
    act(() => { vi.advanceTimersByTime(60000); });
    expect(dialog()).toBeNull();
  });

  it('Escape (the dialog cancel event) closes it like Not now', async () => {
    show();
    act(() => { dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })); });
    expect(dialog()).toBeNull();
    expect(await events()).toHaveLength(0);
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

  it('the question puts the stars before the text, and Not now is a plain link beside no filled button', () => {
    show();
    const body = dialog()!;
    const intro = [...body.querySelectorAll('p')].find((p) => p.textContent?.startsWith('Stars help other people'))!;
    expect(Boolean(star(5).compareDocumentPosition(intro) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(button(/^not now$/i)!.className).not.toMatch(/primary|secondary/);
  });

  it('five stars thanks: the title says it, then the question over a paper note, the signature, the share line and Done', () => {
    show();
    act(() => star(5).click());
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

  const YES = /^send and show them$/i;
  const NO = /^send just to me$/i;
  const CLOSE = /^close without sending$/i;
  const ASK = 'May PDkef show these words on the site, with your region and no name?';

  it('typed words bring the one question and two equal answers in place of the share line and Done', async () => {
    show();
    act(() => star(5).click());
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
    show();
    act(() => star(5).click());
    type('Saved my afternoon');
    act(() => button(NO)!.click());
    expect(await comments()).toEqual([{ name: 'tool_rating_comment', properties: SAVED }]);
    expect(container.querySelector('textarea')).toBeNull();
    expect(container.querySelector('[role="status"]')!.textContent).toBe('Got it, thank you. Only I will read it.');
    expect(localStorage.getItem('pdkef:my-words-kept')).toBe('1');
    act(() => button(/^done$/i)!.click());
    expect(await comments()).toHaveLength(1);
  });

  it('Send and show them sends the words once, with the OK to show them, and says where they may appear', async () => {
    show();
    act(() => star(5).click());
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
      show();
      act(() => star(5).click());
      type('Half a thought');
      act(leave);
      expect(dialog()).toBeNull();
      expect(await comments()).toEqual([]);
    }
  });

  it('a press outside the dialog does not throw away unsent words, and closes it again once there are none', () => {
    show();
    act(() => star(5).click());
    type('Half a thought');
    act(() => dialog()!.click());
    expect(container.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('Half a thought');
    type('');
    act(() => dialog()!.click());
    expect(dialog()).toBeNull();
  });

  it('a press outside closes the dialog after the words were sent, but not the second half of a double press', () => {
    show();
    act(() => star(5).click());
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
    show();
    act(() => star(5).click());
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
    const he = hebrewShellMessages;
    act(() => render(<RatingPrompt tool="merge" downloaded messages={he} />, container));
    act(() => { vi.advanceTimersByTime(1500); });
    act(() => [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === he.ratingStarOther.replace('{count}', '5'))!.click());
    type('חסך לי זמן');
    const labels = [...container.querySelectorAll('button')].map((b) => b.textContent);
    expect(container.textContent).toContain('אפשר להציג את המילים האלה באתר, עם האזור שלכם ובלי שם?');
    expect(labels).toEqual(expect.arrayContaining(['לשלוח ולהציג', 'לשלוח רק אליי', 'סגירה בלי לשלוח']));
  });

  it('a low rating takes a bug to the private form over the rating, and an idea to Discussions in a new tab', () => {
    show();
    act(() => star(2).click());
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
    show();
    act(() => star(n).click());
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
    show();
    act(() => star(n).click());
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
    show();
    act(() => star(5).click());
    for (const answer of [YES, NO]) {
      type('Hhhhhhh');
      expect(container.querySelector('[role="alert"]')).toBeNull();
      act(() => button(answer)!.click());
      expect(await comments()).toEqual([]);
      expect(container.querySelector('[role="alert"]')?.textContent).toContain('meaningful feedback');
    }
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
    expect(await events()).toHaveLength(0);
    expect(container.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('The page order came out wrong');
    act(() => button(/^send$/i)!.click());
    expect((await events()).find((e) => e.name === 'tool_rating')!.properties).toEqual({ tool: 'merge', stars: 3 });
    expect((await events()).find((e) => e.name === 'tool_rating_comment')!.properties).toEqual({ tool: 'merge', stars: 3, comment: 'The page order came out wrong' });
  });

  it('a low rating can still be walked away from: nothing is sent or remembered as rated', async () => {
    show();
    act(() => star(2).click());
    type('half written');
    act(() => button(/not now/i)!.click());
    expect(dialog()).toBeNull();
    expect(await events()).toHaveLength(0);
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
