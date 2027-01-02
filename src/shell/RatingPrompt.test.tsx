import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { eventsFrom, SINK_HOST } from '../test/support/sinkEvents.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../test/support/beaconRecorder.ts';
import ReviewWindow from './ReviewWindow.tsx';
import RatingPrompt, { resetRatingPromptForTests, useDownloaded } from './RatingPrompt.tsx';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { resetUsageEventsForTests } from '#lib/telemetry/productAnalytics.ts';

describe('RatingPrompt', () => {
  let container: HTMLElement;
  let rec: BeaconRecorder;
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    resetRatingPromptForTests();
    resetUsageEventsForTests();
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
  const mount = (downloaded: boolean) => act(() => render(<RatingPrompt tool="compress" downloaded={downloaded} />, container));
  const buttons = () => [...container.querySelectorAll('button')];
  const stars = () => buttons().filter((b) => /star/.test(b.getAttribute('aria-label') ?? ''));
  const showAfterDelay = () => { mount(true); act(() => { vi.advanceTimersByTime(1500); }); };

  it('renders nothing until a download happened', () => {
    mount(false);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(container.innerHTML).toBe('');
  });

  it('asks in the quiet inline row, never a dialog, for any tool that hands in no review window', () => {
    act(() => render(<RatingPrompt tool="merge" downloaded={true} />, container));
    act(() => { vi.advanceTimersByTime(1500); });
    expect(container.querySelector('dialog')).toBeNull();
    expect(container.querySelector('[role="group"]')).not.toBeNull();
    expect(stars()).toHaveLength(5);
  });

  it('appears only after the delay and marks the device asked', () => {
    mount(true);
    expect(container.innerHTML).toBe('');
    expect(localStorage.getItem('pdkef:rating-asked-at')).toBeNull();
    act(() => { vi.advanceTimersByTime(1500); });
    expect(container.textContent).toContain("You're one of PDkef's early users. It's new, free and open source, and a rating helps more people find it.");
    expect(stars().map((b) => b.getAttribute('aria-label'))).toEqual(['1 star', '2 stars', '3 stars', '4 stars', '5 stars']);
    expect(Number(localStorage.getItem('pdkef:rating-asked-at'))).toBeGreaterThan(0);
  });

  describe('counting the ask', () => {
    beforeEach(() => {
      vi.stubEnv('PUBLIC_ANALYTICS_HOST', SINK_HOST);
      vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
    });
    afterEach(() => { vi.unstubAllEnvs(); });
    const asked = async () => eventsFrom(await rec.bodies()).filter((event) => event.name === 'rating_asked');

    it.each(['compress', 'redact'] as const)('sends one event when the ask opens (%s)', async (tool) => {
      const prompt = () => act(() => render(<RatingPrompt tool={tool} downloaded={true} review={tool === 'redact' ? ReviewWindow : undefined} />, container));
      prompt();
      expect(await asked()).toHaveLength(0);
      act(() => { vi.advanceTimersByTime(1500); });
      expect(await asked()).toEqual([{ name: 'rating_asked', properties: { tool, first: true } }]);
      act(() => render(null, container));
      prompt();
      act(() => { vi.advanceTimersByTime(5000); });
      expect(await asked()).toHaveLength(1);
    });

    it.each([
      ['already rated', 'pdkef:my-stars', '5'],
      ['asked recently', 'pdkef:rating-asked-at', String(Date.now())],
    ])('sends nothing when the person was %s', async (_label, key, value) => {
      localStorage.setItem(key, value);
      showAfterDelay();
      expect(await asked()).toHaveLength(0);
    });
  });

  describe('already rated on this device', () => {
    const askedAt = () => localStorage.getItem('pdkef:rating-asked-at');
    const voted = () => container.querySelector('p[role="note"]') as HTMLElement | null;
    const filled = () => [...voted()!.querySelectorAll('svg[data-filled]')];

    it('stars 5: a quiet line with five stars, five filled, and no ask', () => {
      localStorage.setItem('pdkef:my-stars', '5');
      showAfterDelay();
      expect(voted()).not.toBeNull();
      expect(voted()!.textContent).toBe('You gave PDkef . Thank you.');
      expect(voted()!.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('5 stars');
      expect(voted()!.querySelectorAll('svg')).toHaveLength(5);
      expect(filled()).toHaveLength(5);
      expect(stars()).toHaveLength(0);
      expect(container.querySelector('dialog, [role="group"]')).toBeNull();
      expect(askedAt()).toBeNull();
    });

    it('stars 3: the lower tail, three filled', () => {
      localStorage.setItem('pdkef:my-stars', '3');
      showAfterDelay();
      expect(voted()!.textContent).toBe('You gave PDkef . Thank you for telling me.');
      expect(voted()!.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('3 stars');
      expect(filled()).toHaveLength(3);
    });

    it('a legacy marker only: the plain thanks', () => {
      localStorage.setItem('pdkef:rated:split', '1');
      showAfterDelay();
      expect(voted()!.textContent).toBe('Thank you for rating PDkef.');
      expect(voted()!.querySelector('svg')).toBeNull();
      expect(askedAt()).toBeNull();
    });

    it('a tool with the review window gets the same line and no dialog', () => {
      localStorage.setItem('pdkef:my-stars', '4');
      act(() => render(<RatingPrompt tool="sign" downloaded={true} review={ReviewWindow} />, container));
      act(() => { vi.advanceTimersByTime(1500); });
      expect(voted()).not.toBeNull();
      expect(container.querySelector('dialog')).toBeNull();
      expect(askedAt()).toBeNull();
    });
  });

  describe('remount on the same page', () => {
    it('shows the ask at once, without asking again', () => {
      mount(false);
      mount(true);
      act(() => { vi.advanceTimersByTime(1500); });
      expect(stars()).toHaveLength(5);
      const askedAt = localStorage.getItem('pdkef:rating-asked-at');
      act(() => render(null, container));
      expect(container.innerHTML).toBe('');
      mount(true);
      expect(stars()).toHaveLength(5);
      act(() => { vi.advanceTimersByTime(5000); });
      expect(localStorage.getItem('pdkef:rating-asked-at')).toBe(askedAt);
    });

    it('keeps the follow-up after a 5-star rating', () => {
      showAfterDelay();
      act(() => stars()[4].click());
      act(() => render(null, container));
      mount(true);
      expect(container.textContent).toContain('Thank you, that really helps');
    });

    it('a fresh instance with downloaded=false starts hidden', () => {
      showAfterDelay();
      act(() => render(null, container));
      mount(false);
      expect(container.innerHTML).toBe('');
    });
  });

  describe('words of the tool above the question', () => {
    const withLead = (tool: 'redact' | 'compress') => {
      act(() => render(<RatingPrompt tool={tool} downloaded={true} lead="Saved to your device." review={tool === 'redact' ? ReviewWindow : undefined} />, container));
      act(() => { vi.advanceTimersByTime(1500); });
    };

    it('the review window shows them', () => {
      withLead('redact');
      expect(container.querySelector('dialog [data-rating-lead]')!.textContent).toBe('Saved to your device.');
    });

    it('the inline row does not show them', () => {
      withLead('compress');
      expect(container.querySelector('[role="group"]')).not.toBeNull();
      expect(container.querySelector('[data-rating-lead]')).toBeNull();
      expect(container.textContent).not.toContain('Saved to your device.');
    });
  });

  describe('never in the middle of something', () => {
    const press = (type: string, pointerId = 1) => act(() => { window.dispatchEvent(Object.assign(new Event(type), { pointerId })); });
    const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
    const shown = () => container.innerHTML !== '';

    it('waits for a drag to end, and then for a quiet moment', () => {
      mount(true);
      press('pointerdown');
      wait(10_000);
      expect(shown()).toBe(false);
      press('pointerup');
      wait(1499);
      expect(shown()).toBe(false);
      wait(1);
      expect(shown()).toBe(true);
    });

    it('waits while one finger is still down, whatever a key or another finger does', () => {
      mount(true);
      press('pointerdown', 1);
      press('keydown');
      press('pointerdown', 2);
      press('pointerup', 2);
      wait(10_000);
      expect(shown()).toBe(false);
      press('pointerup', 1);
      wait(1500);
      expect(shown()).toBe(true);
    });

    // A finger that starts to scroll is reported as cancelled while it is still down; only the scrolling says it goes on.
    it.each(['keydown', 'pointercancel', 'scroll'])('starts waiting again after a %s', (type) => {
      mount(true);
      wait(1000);
      press(type);
      wait(1000);
      expect(shown()).toBe(false);
      wait(500);
      expect(shown()).toBe(true);
    });
  });

  it('clears the timer on unmount', () => {
    mount(true);
    act(() => render(null, container));
    act(() => { vi.advanceTimersByTime(5000); });
    expect(localStorage.getItem('pdkef:rating-asked-at')).toBeNull();
  });

  it('stays hidden inside the 14-day gap', () => {
    localStorage.setItem('pdkef:rating-asked-at', String(Date.now()));
    mount(true);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(container.innerHTML).toBe('');
  });

  it('a high rating sends, remembers, and offers Share and GitHub', async () => {
    showAfterDelay();
    act(() => stars()[3].click());
    expect(await rec.bodies()).toContainEqual({ name: 'tool_rating', properties: { tool: 'compress', stars: 4, key: localStorage.getItem('pdkef:my-vote-key') } });
    expect(localStorage.getItem('pdkef:rated:compress')).toBe('1');
    expect(localStorage.getItem('pdkef:my-stars')).toBe('4');
    expect(container.textContent).toContain("Thank you, that really helps. Know someone who'd use it?");
    expect(stars()).toHaveLength(0);
    expect(buttons().map((b) => b.textContent)).toEqual(['Share', 'Send']);
    const gh = container.querySelector('a') as HTMLAnchorElement;
    expect(gh.textContent).toBe('Star it on GitHub');
    expect(gh.getAttribute('href')).toBe('https://github.com/shlomsh/pdkef');
    expect(gh.target).toBe('_blank');
    expect(gh.rel).toBe('noopener noreferrer');
  });

  // On iPhone the tap that rated also landed on "Star it on GitHub", which appeared under the finger.
  it('ignores a follow-up activation in the first half second, then lets it through', () => {
    showAfterDelay();
    act(() => stars()[4].click());
    const click = () => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true });
      (container.querySelector('a') as HTMLAnchorElement).dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(click()).toBe(true);
    act(() => { vi.advanceTimersByTime(600); });
    expect(click()).toBe(false);
  });

  it('a low rating offers the private form, past the settle window', async () => {
    showAfterDelay();
    act(() => stars()[1].click());
    expect(await rec.bodies()).toContainEqual({ name: 'tool_rating', properties: { tool: 'compress', stars: 2, key: localStorage.getItem('pdkef:my-vote-key') } });
    expect(container.textContent).toContain("Thank you. If something went wrong, I'd love to hear about it.");
    expect(container.querySelector('a')).toBeNull();
    expect(buttons().map((b) => b.textContent)).toEqual(['Tell the team', 'Send']);
    act(() => buttons()[0].click());
    expect(document.querySelector('dialog')).toBeNull();
    act(() => { vi.advanceTimersByTime(600); });
    act(() => buttons()[0].click());
    expect(document.querySelector('dialog [aria-pressed="true"]')?.textContent).toBe('A problem');
  });

  describe('comment form', () => {
    const form = () => container.querySelector('form') as HTMLFormElement | null;
    const input = () => container.querySelector('form input') as HTMLInputElement;
    const submit = (value: string) => {
      act(() => { vi.advanceTimersByTime(600); }); // past the follow-up's settle window
      act(() => { input().value = value; input().dispatchEvent(new Event('input', { bubbles: true })); });
      act(() => { form()!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    };
    const comments = async () => (await rec.bodies()).filter((e) => (e as { name: string }).name === 'tool_rating_comment');

    it('shows after a high rating, never focused', () => {
      showAfterDelay();
      act(() => stars()[3].click());
      expect(input().maxLength).toBe(500);
      expect(input().getAttribute('aria-label')).toBe('Want to add a few words?');
      expect(document.activeElement).not.toBe(input());
    });

    it('shows after a low rating too', () => {
      showAfterDelay();
      act(() => stars()[1].click());
      expect(form()).not.toBeNull();
    });

    it('whitespace sends nothing', async () => {
      showAfterDelay();
      act(() => stars()[3].click());
      submit('   ');
      expect(await comments()).toHaveLength(0);
      expect(form()).not.toBeNull();
    });

    it('words that are not words send nothing, say so, and the form keeps them until they are real', async () => {
      showAfterDelay();
      act(() => stars()[3].click());
      submit('asdfgh');
      expect(await comments()).toHaveLength(0);
      expect(form()).not.toBeNull();
      expect(input().value).toBe('asdfgh');
      expect(container.querySelector('[role="alert"]')?.textContent).toContain('meaningful feedback');
      act(() => { input().value = 'nice and fast'; input().dispatchEvent(new Event('input', { bubbles: true })); });
      expect(container.querySelector('[role="alert"]')).toBeNull();
      act(() => { form()!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
      expect(await comments()).toHaveLength(1);
    });

    it('keeps the tapped stars when the prompt moves before the comment', async () => {
      showAfterDelay();
      act(() => stars()[4].click());
      act(() => render(null, container));
      mount(true);
      vi.advanceTimersByTime(1000);
      submit('moved');
      expect(await comments()).toHaveLength(1);
      expect((await comments())[0]).toEqual({ name: 'tool_rating_comment', properties: { tool: 'compress', stars: 5, comment: 'moved', key: localStorage.getItem('pdkef:my-vote-key') } });
    });

    it('keeps the thanks, not a fresh form, when the prompt moves after a comment', async () => {
      showAfterDelay();
      act(() => stars()[4].click());
      submit('once');
      act(() => render(null, container));
      mount(true);
      expect(form()).toBeNull();
      expect(container.textContent).toContain('Got it, thank you.');
      expect(await comments()).toHaveLength(1);
    });

    it('keeps the form when the comment could not be sent', async () => {
      showAfterDelay();
      act(() => stars()[4].click());
      rec.restore();
      rec = installBeaconRecorder({ returns: false }); // the browser refuses the beacon
      submit('hello');
      expect(form()).not.toBeNull();
    });

    it('sends one comment with the tapped stars and shows thanks', async () => {
      showAfterDelay();
      act(() => stars()[3].click());
      submit(' lovely ');
      expect(await comments()).toHaveLength(1);
      expect((await comments())[0]).toEqual({ name: 'tool_rating_comment', properties: { tool: 'compress', stars: 4, comment: 'lovely', key: localStorage.getItem('pdkef:my-vote-key') } });
      expect(form()).toBeNull();
      expect(container.textContent).toContain('Got it, thank you.');
    });

    it('the send button ignores a tap inside the settle window', async () => {
      showAfterDelay();
      act(() => stars()[3].click());
      act(() => { input().value = 'hi'; input().dispatchEvent(new Event('input', { bubbles: true })); });
      const event = new MouseEvent('click', { bubbles: true, cancelable: true });
      container.querySelector('form button')!.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(await comments()).toHaveLength(0);
    });
  });

  describe('Share', () => {
    // Forced: jsdom has no navigator.share or clipboard, so there is no real one to run
    const nav = navigator as unknown as Record<string, unknown>;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: removes the share and clipboard mocks again
    afterEach(() => { delete nav.share; delete nav.clipboard; document.head.querySelectorAll('link[rel=canonical]').forEach((l) => l.remove()); });
    const tapShare = () => {
      showAfterDelay();
      act(() => stars()[4].click());
      act(() => { vi.advanceTimersByTime(600); }); // past the follow-up's settle window
      return act(async () => { buttons()[0].click(); });
    };

    it('uses navigator.share with the canonical url', async () => {
      const link = document.createElement('link');
      link.rel = 'canonical';
      link.href = 'https://pdkef.com/compress/';
      document.head.appendChild(link);
      document.title = 'Compress PDF';
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no navigator.share in jsdom
      const share = vi.fn(() => Promise.resolve());
      nav.share = share;
      await tapShare();
      expect(share).toHaveBeenCalledWith({ title: 'Compress PDF', url: 'https://pdkef.com/compress/' });
    });

    it('swallows a rejected share', async () => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no navigator.share in jsdom
      nav.share = vi.fn(() => Promise.reject(new DOMException('x', 'AbortError')));
      await expect(tapShare()).resolves.toBeUndefined();
      expect(buttons().map((b) => b.textContent)).toEqual(['Share', 'Send']);
    });

    it('copies the link when share is missing', async () => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no navigator.clipboard in jsdom
      const writeText = vi.fn(() => Promise.resolve());
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no navigator.clipboard in jsdom
      nav.clipboard = { writeText };
      await tapShare();
      expect(writeText).toHaveBeenCalledWith(location.origin + location.pathname);
      expect(buttons()[0].textContent).toBe('Link copied');
    });

    it('falls back to a plain link when the clipboard fails too', async () => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no navigator.clipboard in jsdom
      nav.clipboard = { writeText: vi.fn(() => Promise.reject(new Error('no'))) };
      await tapShare();
      const links = [...container.querySelectorAll('a')];
      expect(links[0].getAttribute('href')).toBe(location.origin + location.pathname);
      expect(buttons().map((b) => b.textContent)).toEqual(['Send']);
    });
  });

  it('useDownloaded flips on a recorded download only', () => {
    function Probe() { return <i>{String(useDownloaded())}</i>; }
    act(() => render(<Probe />, container));
    act(() => recordAction('add_files'));
    expect(container.textContent).toBe('false');
    act(() => recordAction('download'));
    expect(container.textContent).toBe('true');
  });

  // Share PDF is how a phone takes the result; in a page opened inside another app, Download replaces the page with the PDF.
  it('useDownloaded also flips on a completed share', () => {
    function Probe() { return <i>{String(useDownloaded())}</i>; }
    act(() => render(<Probe />, container));
    act(() => recordAction('share'));
    expect(container.textContent).toBe('true');
  });
});
