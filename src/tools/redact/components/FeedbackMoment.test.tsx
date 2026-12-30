import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { setScreen } from '../../../test/support/screen.ts';
import FeedbackMoment from './FeedbackMoment.tsx';

describe('the invitation to give feedback in Redact (PDK-299)', () => {
  let container: HTMLElement;
  const file = new File([], 'agreement.pdf');
  let tapped: string[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    tapped = [];
    container = document.body.appendChild(document.createElement('div'));
  });
  afterEach(() => {
    render(null, container);
    container.remove();
    document.querySelector('dialog')?.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const marks = (count: number, { of = file, busy = false }: { of?: File; busy?: boolean } = {}) =>
    act(() => render(<FeedbackMoment file={of} marks={count} busy={busy} onTap={(button) => tapped.push(button)} />, container));
  const wait = (seconds: number) => act(() => { vi.advanceTimersByTime(seconds * 1000); });
  const leaveByTheTop = () => act(() => { document.dispatchEvent(new MouseEvent('mouseout', { clientY: -1 })); });
  const invited = () => document.querySelector('dialog[aria-labelledby]') !== null;
  /** Half a minute of work, then everything taken off. */
  const giveUp = () => { marks(1); wait(30); marks(0); wait(5); };

  it('never comes for undo or an empty page alone, however long', () => {
    giveUp();
    wait(600);
    expect(invited()).toBe(false);
  });

  it('comes when someone who gave up heads for the tabs, and once in 14 days', () => {
    giveUp();
    leaveByTheTop();
    expect(document.body.textContent).toContain("hasn't been useful so far");
    act(() => [...document.querySelectorAll('button')].find((b) => b.textContent === "I'm just browsing")!.click());
    expect(invited()).toBe(false);
    leaveByTheTop();
    expect(invited()).toBe(false);
  });

  it.each([['Tell the team', 'tell_team'], ["I'm just browsing", 'just_browsing'], ['Not now', 'not_now'], ['Close', 'close']])('says that %s was tapped, once', (label, name) => {
    giveUp();
    leaveByTheTop();
    act(() => [...document.querySelectorAll<HTMLButtonElement>('dialog button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label)!.click());
    expect(tapped).toEqual([name]);
    expect(document.querySelector('textarea') !== null).toBe(name === 'tell_team');
  });

  it('says nothing when a click outside closes it', () => {
    giveUp();
    leaveByTheTop();
    act(() => document.querySelector('dialog')!.click());
    expect(invited()).toBe(false);
    expect(tapped).toEqual([]);
  });

  it('comes when someone heads for the tabs with marks on the page and no file taken', () => {
    marks(1);
    wait(20);
    marks(2);
    wait(10);
    leaveByTheTop();
    expect(invited()).toBe(true);
  });

  it.each<[string, () => void]>([
    ['one stray mark was taken back', () => { marks(1); wait(3); marks(0); wait(60); }],
    ['two stray marks were taken back far apart', () => { marks(1); wait(2); marks(0); wait(40); marks(1); wait(2); marks(0); wait(60); }],
    ['they only just cleared the page', () => { marks(1); wait(60); marks(0); wait(4); }],
    ['they only just added a mark', () => { giveUp(); marks(1); wait(4); }],
    ['it is the practice file', () => { for (const count of [1, 0]) { marks(count, { of: new File([], 'PDkef practice letter.pdf') }); wait(60); } }],
    ['they replaced the file with another and only started on it', () => { marks(3); wait(60); marks(1, { of: new File([], 'mine.pdf') }); wait(20); }],
    ['nothing was ever marked', () => { marks(0); wait(60); }],
    ['another file was chosen', () => { marks(1); wait(60); marks(0, { of: new File([], 'other.pdf') }); wait(60); }],
    ['another window is up', () => { giveUp(); document.body.appendChild(document.createElement('dialog')).setAttribute('open', ''); }],
    ['a save is running', () => { giveUp(); marks(0, { busy: true }); }],
    ...(['download', 'share', 'save_to_drive'] as const).map((how): [string, () => void] => [`they took the file (${how})`, () => { marks(1); wait(60); act(() => recordAction(how)); marks(0); wait(60); }]),
  ])('stays away when %s', (_, before) => {
    before();
    leaveByTheTop();
    expect(invited()).toBe(false);
  });

  it('on a phone, comes on return after a minute away, not after a glance elsewhere', () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's page is always in view
    const hidden = vi.spyOn(document, 'hidden', 'get');
    const away = (seconds: number) => {
      for (const now of [true, false]) {
        // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's page is always in view
        hidden.mockReturnValue(now);
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        if (now) wait(seconds);
      }
    };
    setScreen({ pointer: 'coarse' });
    marks(1);
    away(60); // marks still on: work to go on with
    expect(invited()).toBe(false);
    setScreen({ pointer: 'fine' });
    giveUp();
    away(60); // a computer: another tab is not leaving
    expect(invited()).toBe(false);
    setScreen({ pointer: 'coarse' });
    away(59);
    expect(invited()).toBe(false);
    away(60);
    expect(invited()).toBe(true);
  });
});
