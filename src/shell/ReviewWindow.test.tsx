import { http, HttpResponse } from 'msw';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../test/support/beaconRecorder.ts';
import { answerNetwork, server } from '../test/support/network.ts';
import RatingPrompt, { resetRatingPromptForTests } from './RatingPrompt.tsx';
import ReviewWindow, { MOOD_MS, type ReviewDid } from './ReviewWindow.tsx';
import { hebrewShellMessages } from './shellMessages';

answerNetwork();

const DAY = 24 * 60 * 60 * 1000;
const WORDS = 'I hid the names in a contract before sending it.';

describe("Redact's review window (PDK-303)", () => {
  let container: HTMLElement;
  let rec: BeaconRecorder;
  let did: ReviewDid[];
  let placeAnswered: Promise<void>;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    localStorage.clear();
    resetRatingPromptForTests();
    setReportingEnabledForTests(true);
    rec = installBeaconRecorder();
    did = [];
    container = document.createElement('div');
    document.body.appendChild(container);
    placeIs({ country: 'KE', place: 'Nakuru, Kenya' });
  });
  afterEach(() => {
    rec.restore();
    setReportingEnabledForTests(false);
    vi.useRealTimers();
    render(null, container);
    container.remove();
  });
  function placeIs(answer: object) {
    placeAnswered = new Promise((resolve) => {
      server.use(http.get('*/api/place', () => { resolve(); return HttpResponse.json(answer); }));
    });
  }
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  const open = (messages?: typeof hebrewShellMessages) => {
    act(() => render(<RatingPrompt tool="redact" downloaded={true} lead="Saved to your device." review={ReviewWindow} onReview={(d) => did.push(d)} {...(messages ? { messages } : {})} />, container));
    wait(1500);
  };
  const dialog = () => container.querySelector<HTMLDialogElement>('dialog');
  const step = () => dialog()?.dataset.reviewStep;
  const stars = () => [...container.querySelectorAll<HTMLButtonElement>('button[aria-label$=" star"], button[aria-label$=" stars"]')];
  const byLabel = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  const send = () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const mood = () => container.querySelector<HTMLElement>('span[aria-hidden="true"]')!.dataset.stars;
  const type = (text: string) => {
    const box = container.querySelector<HTMLTextAreaElement>('textarea')!;
    act(() => { box.value = text; box.dispatchEvent(new Event('input', { bubbles: true })); });
  };
  const outside = () => act(() => { dialog()!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  const sent = async () => ((await rec.bodies()) as { name: string; properties: Record<string, unknown> }[]).filter((e) => e.name !== 'rating_asked');
  const gaveFive = (daysAgo?: number) => {
    localStorage.setItem('pdkef:my-stars', '5');
    if (daysAgo !== undefined) localStorage.setItem('pdkef:rating-asked-at', String(Date.now() - daysAgo * DAY));
  };

  describe('someone new', () => {
    it('is asked for stars, with what the tool says of the file under them', () => {
      open();
      expect(step()).toBe('stars');
      expect(container.querySelector('#rating-modal-title')!.textContent).toBe('How did we do?');
      expect(stars()).toHaveLength(5);
      expect(stars()[4].compareDocumentPosition(container.querySelector('[data-rating-lead]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(container.querySelector('#rating-modal-title')!.hasAttribute('autofocus')).toBe(true);
      expect(did).toEqual([{ action: 'see_review_window', asks: 'stars' }]);
    });

    it('five stars go at once, the hoopoe answers, and only then come the words', async () => {
      open();
      expect(mood()).toBeUndefined();
      act(() => stars()[4].click());
      expect(mood()).toBe('5');
      expect(step()).toBe('stars');
      const [vote, ...more] = await sent();
      expect(more).toEqual([]);
      expect(vote).toMatchObject({ name: 'tool_rating', properties: { tool: 'redact', stars: 5 } });
      wait(900);
      expect(step()).toBe('five');
      expect(container.querySelector('#rating-modal-title')!.textContent).toBe('Five stars! Thank you!');
      expect(document.activeElement?.id).toBe('rating-modal-title');
    });

    it('a second press while the hoopoe answers counts nothing twice and changes nothing', async () => {
      open();
      act(() => stars()[4].click());
      act(() => stars()[4].click());
      act(() => stars()[1].click());
      expect(mood()).toBe('5');
      wait(900);
      expect(step()).toBe('five');
      expect(await sent()).toHaveLength(1);
    });

    it('a mouse over the stars fills them and moves the hoopoe, and leaving puts both back', () => {
      open();
      act(() => { stars()[2].dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' })); });
      expect(mood()).toBe('3');
      expect(container.querySelectorAll('[data-filled]')).toHaveLength(3);
      act(() => { stars()[2].parentElement!.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' })); });
      expect(mood()).toBeUndefined();
      expect(container.querySelectorAll('[data-filled]')).toHaveLength(0);
    });
  });

  describe('one to four stars', () => {
    const REASON = 'The page order came out wrong.';
    const give = (n: number) => {
      open();
      act(() => stars()[n - 1].click());
      wait(MOOD_MS);
    };
    const filled = () => container.querySelectorAll('button[data-filled]').length;
    const alert = () => container.querySelector('[role="alert"]')?.textContent;

    it('send nothing yet and ask what happened, with the stars given still there and the hoopoe answering them', async () => {
      give(2);
      expect(step()).toBe('reason');
      expect(container.querySelector('#rating-modal-title')!.textContent).toBe('Thank you for being honest');
      expect(document.activeElement?.id).toBe('rating-modal-title');
      expect(filled()).toBe(2);
      expect(stars().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false', 'false']);
      expect(mood()).toBe('2');
      expect(dialog()!.textContent).toContain('Only your stars and these words are sent, never your file.');
      expect(container.querySelector('[data-rating-note]')).toBeNull();
      expect(await sent()).toEqual([]);
    });

    it.each([1, 2, 3, 4])('%i are sent with the reason, which is never for the site, and it says thank you', async (n) => {
      give(n);
      expect(send().disabled).toBe(true);
      type('   ');
      expect(send().disabled).toBe(true);
      type(`  ${REASON} `);
      act(() => send().click());
      const events = await sent();
      expect(events.map((e) => e.name)).toEqual(['tool_rating_comment', 'tool_rating']);
      expect(events[0].properties).toEqual({ tool: 'redact', stars: n, comment: REASON, key: events[1].properties.key });
      expect(events[1].properties).toMatchObject({ tool: 'redact', stars: n });
      expect(step()).toBe('told');
      expect(dialog()!.textContent).toContain("Thank you for telling me. I'll use it to make PDkef better.");
      expect(container.querySelector('textarea, form, [data-rating-note]')).toBeNull();
      expect(localStorage.getItem('pdkef:my-stars')).toBe(String(n));
      expect(did).toHaveLength(1); // only that it opened: a reason is not a review
    });

    it.each([
      ['a word or two', 'Too short', 'A sentence or two is plenty. It helps me see what to fix.'],
      ['letters that are not words', 'asdfasdfasdfasdfasdfasdf', 'We would appreciate meaningful feedback.'],
    ])('%s: nothing is sent and it says what helps, until there is a real reason', async (_, text, line) => {
      give(1);
      type(text);
      act(() => send().click());
      expect(alert()).toBe(line);
      expect(await sent()).toEqual([]);
      expect(localStorage.getItem('pdkef:my-stars')).toBeNull();
      type(REASON);
      expect(alert()).toBeUndefined();
      act(() => send().click());
      expect(await sent()).toHaveLength(2);
    });

    it('a reason that cannot go stays in the box, and the stars are not sent either', () => {
      give(3);
      type(REASON);
      rec.restore();
      rec = installBeaconRecorder({ returns: false });
      act(() => send().click());
      expect(rec.calls.length).toBeGreaterThan(0); // the send was tried, and refused
      expect(step()).toBe('reason');
      expect(container.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe(REASON);
      expect(alert()).toContain('Your words are still here');
      expect(localStorage.getItem('pdkef:my-stars')).toBeNull();
    });

    it('can be changed to other low stars, which keep the reason and go with it', async () => {
      give(1);
      type(REASON);
      act(() => stars()[2].click());
      expect(filled()).toBe(3);
      expect(mood()).toBe('3');
      expect(await sent()).toEqual([]);
      act(() => send().click());
      expect((await sent()).map((e) => e.properties.stars)).toEqual([3, 3]);
    });

    it('can be changed to five, sent once, which bring the words on an empty note', async () => {
      give(1);
      type('I pressed one instead of five');
      act(() => {
        const five = stars()[4];
        five.click();
        // Chrome says so as the pressed star leaves the page, before the next render's handlers are on.
        five.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      });
      expect(step()).toBe('five');
      expect(mood()).toBe('5');
      expect(container.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('');
      expect((await sent()).map((e) => [e.name, e.properties.stars])).toEqual([['tool_rating', 5]]);
    });

    it('a mouse over other stars tries them on, and leaving puts the stars given back', () => {
      give(2);
      act(() => { stars()[3].dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' })); });
      expect(filled()).toBe(4);
      act(() => { stars()[3].parentElement!.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' })); });
      expect(filled()).toBe(2);
      expect(mood()).toBe('2');
    });

    it.each<[string, () => void]>([
      ['the X', () => byLabel('Close').click()],
      ['Escape', () => { dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })); }],
    ])('can be walked away from with %s: nothing is sent or remembered; a press outside waits while there are words', async (_, leave) => {
      give(2);
      type('half written');
      outside();
      expect(step()).toBe('reason');
      act(leave);
      expect(dialog()).toBeNull();
      expect(await sent()).toEqual([]);
      expect(localStorage.getItem('pdkef:my-stars')).toBeNull();
    });

    it('a bug goes to the private form over this window, and back to what was written', () => {
      give(2);
      type('It lost my page');
      act(() => [...container.querySelectorAll('button')].find((b) => b.textContent === 'Report a bug')!.click());
      expect(document.querySelector('#feedback-title')?.textContent).toBe('Help us make this right');
      act(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Not now' && b.closest('[aria-labelledby="feedback-title"]'))!.click());
      expect(document.querySelector('#feedback-title')).toBeNull();
      expect(container.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('It lost my page');
    });

    it('read in Hebrew with the Hebrew words', () => {
      const he = hebrewShellMessages;
      open(he);
      act(() => byLabel(he.ratingStarOther.replace('{count}', '2')).click());
      wait(MOOD_MS);
      for (const line of [he.ratingExplainTitle, he.ratingExplainBody, he.ratingExplainPrivate, he.ratingReportBug, he.ratingCommentSend]) expect(dialog()!.textContent).toContain(line);
      expect(container.querySelector<HTMLTextAreaElement>('textarea')!.placeholder).toBe(he.ratingExplainHint);
    });
  });

  describe('someone who gave five stars before', () => {
    it('goes straight to the words, and is not counted as asked for a rating', async () => {
      gaveFive(20);
      open();
      expect(step()).toBe('again');
      expect(container.querySelector('#rating-modal-title')!.textContent).toBe('Your five stars made our day!');
      expect(mood()).toBe('5');
      expect(did).toEqual([{ action: 'see_review_window', asks: 'words' }]);
      expect(await rec.bodies()).toEqual([]);
    });

    it('is asked when nothing says when they were last asked', () => {
      gaveFive();
      open();
      expect(step()).toBe('again');
    });

    it.each<[string, () => void]>([
      ['was asked less than 14 days ago', () => gaveFive(13)],
      ['already sent words', () => { gaveFive(60); localStorage.setItem('pdkef:my-words-sent', '1'); }],
      ['sent private words before this window existed', () => { gaveFive(60); localStorage.setItem('pdkef:my-words-kept', '1'); }],
      ['gave four stars', () => { gaveFive(60); localStorage.setItem('pdkef:my-stars', '4'); }],
    ])('is left with the quiet line when they %s', (_, before) => {
      before();
      open();
      expect(dialog()).toBeNull();
      expect(container.querySelector('p[role="note"]')).not.toBeNull();
    });

    it('sends the words with their five stars and no second rating, and is never asked again', async () => {
      gaveFive(20);
      open();
      type(WORDS);
      act(() => send().click());
      const events = await sent();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ name: 'tool_rating_comment', properties: { tool: 'redact', stars: 5, comment: WORDS, share: true } });
      expect(did[1]).toEqual({ action: 'send_review', asks: 'words', hidden: false });
      act(() => render(null, container));
      resetRatingPromptForTests();
      vi.setSystemTime(Date.now() + 400 * DAY);
      open();
      expect(dialog()).toBeNull();
    });

    it('who closes it is not asked again for 14 days', () => {
      gaveFive(20);
      open();
      act(() => byLabel('Close').click());
      expect(dialog()).toBeNull();
      act(() => render(null, container));
      resetRatingPromptForTests();
      vi.setSystemTime(Date.now() + 13 * DAY);
      open();
      expect(dialog()).toBeNull();
      act(() => render(null, container));
      resetRatingPromptForTests();
      vi.setSystemTime(Date.now() + DAY);
      open();
      expect(step()).toBe('again');
    });
  });

  describe('the words', () => {
    beforeEach(() => { gaveFive(20); });

    it('names the place this request comes from on the note', async () => {
      open();
      await placeAnswered;
      await vi.waitUntil(() => container.querySelector('[data-rating-place]'));
      expect(container.querySelector('[data-rating-place]')!.textContent).toBe('Nakuru, Kenya');
      expect(container.querySelector('[data-rating-place] img')!.getAttribute('src')).toBe('/flags/KE.svg');
    });

    it('may be shown unless the box is ticked, which starts empty', async () => {
      open();
      const box = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      expect(box.checked).toBe(false);
      expect(box.closest('label')!.textContent).toBe("Please don't show this on the site");
      type(WORDS);
      act(() => box.click());
      act(() => send().click());
      expect((await sent())[0].properties).not.toHaveProperty('share');
      expect(step()).toBe('hidden');
      expect(container.querySelector('[data-rating-note]')).toBeNull();
      expect(dialog()!.textContent).toContain('Nobody else will see it.');
      expect(localStorage.getItem('pdkef:my-words-kept')).toBe('redact');
      expect(did[1]).toEqual({ action: 'send_review', asks: 'words', hidden: true });
    });

    it('once sent, are shown on the note as they may look on the site', () => {
      open();
      type(`  ${WORDS} `);
      act(() => send().click());
      expect(step()).toBe('shown');
      expect(container.querySelector('[data-rating-note] p')!.textContent).toBe(WORDS);
      expect(container.querySelector('textarea, form')).toBeNull();
      expect(document.activeElement?.id).toBe('rating-modal-title');
    });

    it('cannot be sent empty, and letters that are not words stay with a hint', async () => {
      open();
      expect(send().disabled).toBe(true);
      type('asdfgh');
      act(() => send().click());
      expect(container.querySelector('[role="alert"]')!.textContent).toBe('We would appreciate meaningful feedback.');
      expect(await sent()).toEqual([]);
      expect(localStorage.getItem('pdkef:my-words-sent')).toBeNull();
    });

    it('that cannot go stay in the box, and it says so', () => {
      open();
      type(WORDS);
      rec.restore();
      const noBeacon = Object.getOwnPropertyDescriptor(navigator, 'sendBeacon');
      Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: () => false });
      act(() => send().click());
      if (noBeacon) Object.defineProperty(navigator, 'sendBeacon', noBeacon);
      else Reflect.deleteProperty(navigator, 'sendBeacon');
      expect(step()).toBe('again');
      expect(container.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe(WORDS);
      expect(container.querySelector('[role="alert"]')!.textContent).toContain('Your words are still here');
      expect(localStorage.getItem('pdkef:my-words-sent')).toBeNull();
    });

    it('a press outside closes an empty window, never one with unsent words; the X still does', () => {
      open();
      type(WORDS);
      outside();
      expect(dialog()).not.toBeNull();
      type('');
      outside();
      expect(dialog()).toBeNull();
    });

    it('the second half of a double press on Send does not close the thanks', () => {
      open();
      type(WORDS);
      act(() => send().click());
      outside();
      expect(step()).toBe('shown');
      wait(500);
      outside();
      expect(dialog()).toBeNull();
    });

    it('Escape closes it', () => {
      open();
      act(() => { dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })); });
      expect(dialog()).toBeNull();
    });

    it('stands without a place until the server says one', () => {
      open();
      expect(container.querySelector('[data-rating-place]')).toBeNull();
      expect(container.querySelector('[data-rating-note]')!.textContent).toContain('Blur & Redact');
    });

    it('reads in Hebrew with the Hebrew words', () => {
      open(hebrewShellMessages);
      const text = dialog()!.textContent;
      for (const line of ['עשיתם לנו את היום!', 'נא לא להציג באתר', 'אני קורא אישית כל פידבק.', 'שליחה']) expect(text).toContain(line);
    });
  });
});
