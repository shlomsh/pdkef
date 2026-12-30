import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import FeedbackMoment from './FeedbackMoment.tsx';

describe('the invitation to give feedback in Redact (PDK-299)', () => {
  let container: HTMLElement;
  const file = {};
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    container = document.body.appendChild(document.createElement('div'));
  });
  afterEach(() => {
    render(null, container);
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const marks = (count: number, { of = file, busy = false }: { of?: object; busy?: boolean } = {}) =>
    act(() => render(<FeedbackMoment file={of} marks={count} busy={busy} />, container));
  const wait = (seconds: number) => act(() => { vi.advanceTimersByTime(seconds * 1000); });
  const leaveByTheTop = () => act(() => { document.dispatchEvent(new MouseEvent('mouseout', { clientY: -1 })); });
  const invited = () => container.querySelector('dialog') !== null;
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
    expect(container.textContent).toContain("hasn't been useful so far");
    act(() => [...container.querySelectorAll('button')].find((b) => b.textContent === "I'm just browsing")!.click());
    expect(invited()).toBe(false);
    leaveByTheTop();
    expect(invited()).toBe(false);
  });

  it.each<[string, () => void]>([
    ['one stray mark was taken back', () => { marks(1); wait(3); marks(0); wait(60); }],
    ['they only just cleared the page', () => { marks(1); wait(60); marks(0); wait(4); }],
    ['marks are still on the page', () => { giveUp(); marks(1); }],
    ['nothing was ever marked', () => { marks(0); wait(60); }],
    ['another file was chosen', () => { marks(1); wait(60); marks(0, { of: {} }); wait(60); }],
    ['a save is running', () => { giveUp(); marks(0, { busy: true }); }],
    ['they took the file', () => { marks(1); wait(60); act(() => recordAction('download')); marks(0); wait(60); }],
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
        hidden.mockReturnValue(now);
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        if (now) wait(seconds);
      }
    };
    giveUp();
    away(59);
    expect(invited()).toBe(false);
    away(60);
    expect(invited()).toBe(true);
  });
});
