import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installBeaconRecorder, type BeaconRecorder } from '../../../test/support/beaconRecorder.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { INVITED_AT_KEY, sendFeedback } from '#lib/telemetry/feedbackReport.ts';
import { MY_STARS_KEY, RATING_ASK_GAP_MS } from '#lib/telemetry/ratingReport.ts';
import { ASKED_AT_KEY } from '#lib/telemetry/success.ts';
import { ENOUGH_HIGHLIGHTS, QUIET_MS, WORKED_MS } from '../hooks/useFeedbackMoment.ts';
import FeedbackCard from './FeedbackCard.tsx';

describe("Highlight's feedback card", () => {
  let container: HTMLElement;
  let recorder: BeaconRecorder;
  let said = '';
  const mine = new File([], 'lecture.pdf');
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    recorder = installBeaconRecorder();
    setReportingEnabledForTests(true);
    said = '';
    container = document.body.appendChild(document.createElement('div'));
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    document.body.replaceChildren();
    setReportingEnabledForTests(false);
    recorder.restore();
    vi.useRealTimers();
  });
  const page = (made: number, file = mine) => act(() => render(<FeedbackCard file={file} made={made} announce={(message) => { said = message; }} />, container));
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  const doc = (type: string, init?: KeyboardEventInit) => act(() => { document.body.dispatchEvent(new KeyboardEvent(type, { bubbles: true, ...init })); });
  const card = () => container.querySelector('[data-feedback-card]');
  const step = () => document.querySelector('[data-review-step]')?.getAttribute('data-review-step');
  const button = (name: string) => [...container.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!;
  const tap = (name: string) => act(() => button(name).click());
  /** Highlights a few passages, then reads on quietly until the card is due. */
  const work = (file = mine) => { page(1, file); page(ENOUGH_HIGHLIGHTS, file); wait(WORKED_MS); };

  it('comes three minutes after the first highlight, asks for stars and says so to a screen reader', () => {
    page(1);
    page(ENOUGH_HIGHLIGHTS);
    wait(WORKED_MS - 1);
    expect(card()).toBeNull();
    wait(1);
    expect(card()!.textContent).toContain("How's the highlighting going?");
    expect(said).toContain("How's the highlighting going?");
  });

  it('waits for half a minute with nothing touched', () => {
    page(ENOUGH_HIGHLIGHTS);
    wait(WORKED_MS - 1);
    doc('scroll');
    wait(QUIET_MS - 1);
    expect(card()).toBeNull();
    wait(1);
    expect(card()).not.toBeNull();
  });

  it('never comes for two highlights, or on the practice paper', () => {
    page(ENOUGH_HIGHLIGHTS - 1);
    wait(WORKED_MS * 3);
    expect(card()).toBeNull();
    work(new File([], 'PDkef practice paper.pdf'));
    wait(WORKED_MS);
    expect(card()).toBeNull();
  });

  it('waits while a word is being typed or a window is open', () => {
    const note = document.body.appendChild(document.createElement('textarea'));
    note.focus();
    work();
    expect(card()).toBeNull();
    note.blur();
    const open = document.body.appendChild(document.createElement('dialog'));
    open.setAttribute('open', '');
    wait(QUIET_MS);
    expect(card()).toBeNull();
    open.remove();
    wait(QUIET_MS);
    expect(card()).not.toBeNull();
  });

  it.each([
    ['rated in any tool', () => localStorage.setItem(MY_STARS_KEY, '4'), false],
    ['sent a private message long ago', () => { sendFeedback('redact', 'button', 'problem', 'The page never opened', { facts: {}, steps: [] }); localStorage.removeItem(INVITED_AT_KEY); }, false],
    ['passed over the stars 13 days ago', () => localStorage.setItem(ASKED_AT_KEY, String(Date.now() - RATING_ASK_GAP_MS + 864e5)), false],
    ['passed over an invitation 13 days ago', () => localStorage.setItem(INVITED_AT_KEY, String(Date.now() - RATING_ASK_GAP_MS + 864e5)), false],
    ['passed over both 14 days ago', () => { for (const key of [ASKED_AT_KEY, INVITED_AT_KEY]) localStorage.setItem(key, String(Date.now() - RATING_ASK_GAP_MS)); }, true],
  ])('someone who %s: asked %#', (_who, before, asked) => {
    before();
    work();
    expect(card() !== null).toBe(asked);
  });

  it('closed, it leaves them alone for 14 days and then may ask again', () => {
    work();
    tap('Close');
    expect(card()).toBeNull();
    const later = new File([], 'next.pdf');
    work(later);
    expect(card()).toBeNull();
    wait(RATING_ASK_GAP_MS);
    work(new File([], 'later.pdf'));
    expect(card()).not.toBeNull();
  });

  it('goes when they press the page, but not on the way to it by keyboard', () => {
    work();
    doc('keydown', { key: 'Tab' });
    expect(card()).not.toBeNull();
    act(() => { button('5 stars').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); });
    expect(card()).not.toBeNull();
    doc('pointerdown');
    expect(card()).toBeNull();
  });

  it('goes when they scroll on, not at the first few pixels', () => {
    const board = document.body.appendChild(document.createElement('div'));
    work();
    const scrollTo = (top: number) => act(() => { board.scrollTop = top; board.dispatchEvent(new Event('scroll')); });
    scrollTo(10);
    scrollTo(60);
    expect(card()).not.toBeNull();
    scrollTo(400);
    expect(card()).toBeNull();
  });

  it('five stars go at once and lead to the words', () => {
    work();
    tap('5 stars');
    expect(localStorage.getItem(MY_STARS_KEY)).toBe('5');
    wait(1000);
    expect(card()).toBeNull();
    expect(step()).toBe('five');
  });

  it('fewer stars ask what went wrong, and nothing is kept until that is sent', () => {
    work();
    tap('2 stars');
    wait(1000);
    expect(step()).toBe('reason');
    expect(document.querySelectorAll('dialog button[data-filled]')).toHaveLength(2);
    expect(localStorage.getItem(MY_STARS_KEY)).toBeNull();
  });
});
