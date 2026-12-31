import { http, HttpResponse } from 'msw';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../test/support/beaconRecorder.ts';
import { answerNetwork, server } from '../test/support/network.ts';
import RatingPrompt, { resetRatingPromptForTests } from './RatingPrompt.tsx';
import ReviewWindow, { type ReviewDid } from './ReviewWindow.tsx';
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

    it('two stars send nothing yet and open the reason with two stars filled; Back returns to the stars and keeps what was typed', async () => {
      open();
      act(() => stars()[1].click());
      wait(900);
      type('The boxes were hard to draw.');
      expect(container.querySelector('#rating-explain')).not.toBeNull();
      expect(container.querySelectorAll('[data-filled]')).toHaveLength(2);
      expect(await sent()).toEqual([]);
      act(() => [...container.querySelectorAll('button')].find((b) => b.textContent === 'Back')!.click());
      expect(step()).toBe('stars');
      expect(mood()).toBeUndefined();
      act(() => stars()[0].click());
      wait(900);
      expect(container.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('The boxes were hard to draw.');
    });

    it('five stars after all, picked on the reason, are sent once and bring the words', async () => {
      open();
      act(() => stars()[1].click());
      wait(900);
      act(() => stars()[4].click());
      expect(step()).toBe('five');
      expect((await sent()).map((e) => e.properties.stars)).toEqual([5]);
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
