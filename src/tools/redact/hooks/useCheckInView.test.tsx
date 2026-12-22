import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useCheckInView from './useCheckInView.ts';
import { setScreen } from '../../../test/support/screen.ts';

// PDK-185: whether the check section is on screen, and the way to it. Where it really lands is redact-done-strip.spec.js.

/** One observer per watched section; a test says when the section comes on screen and leaves. */
class HeldObserver {
  static live: HeldObserver[] = [];
  watched: Element[] = [];
  constructor(private readonly told: (entries: Array<{ isIntersecting: boolean }>) => void) { HeldObserver.live.push(this); }
  observe(element: Element) { this.watched.push(element); }
  disconnect() { HeldObserver.live = HeldObserver.live.filter((other) => other !== this); }
  say(isIntersecting: boolean) { this.told([{ isIntersecting }]); }
}

describe('useCheckInView (PDK-185)', () => {
  let root: HTMLElement;
  let latest: ReturnType<typeof useCheckInView>;
  beforeEach(() => {
    HeldObserver.live = [];
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no IntersectionObserver; the real one is redact-done-strip.spec.js.
    vi.stubGlobal('IntersectionObserver', HeldObserver);
    root = document.createElement('div');
    document.body.appendChild(root);
  });
  afterEach(() => {
    act(() => render(null, root));
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  function Probe({ listed }: { listed: boolean }) {
    latest = useCheckInView();
    return listed ? <section ref={latest.ref} tabIndex={-1} data-check /> : null;
  }
  const show = (listed: boolean) => act(() => render(<Probe listed={listed} />, root));
  const section = () => root.querySelector<HTMLElement>('[data-check]')!;

  it('follows the section on and off the screen, and starts over once it is gone', () => {
    show(true);
    expect(latest.inView).toBe(false);
    act(() => HeldObserver.live[0]!.say(true));
    expect(latest.inView).toBe(true);
    act(() => HeldObserver.live[0]!.say(false));
    expect(latest.inView).toBe(false);

    act(() => HeldObserver.live[0]!.say(true));
    show(false);
    expect(latest.inView).toBe(false);
    expect(HeldObserver.live).toEqual([]);
  });

  it('waits while the focus is inside the message, which would take it along', () => {
    const message = document.body.appendChild(document.createElement('div'));
    message.setAttribute('data-redact-done-strip', '');
    const close = message.appendChild(document.createElement('button'));
    show(true);
    close.focus();
    act(() => HeldObserver.live[0]!.say(true));
    expect(latest.inView).toBe(false);
  });

  it('is never in view with no section to watch, and going there does nothing', () => {
    show(false);
    expect(HeldObserver.live).toEqual([]);
    expect(latest.inView).toBe(false);
    act(() => latest.show());
    expect(document.activeElement).toBe(document.body);
  });

  it.each([[true, 'auto'], [false, 'smooth']] as const)('goes to the section and puts the focus there without a jump of its own (reduced motion %s: %s)', (reducedMotion, behavior) => {
    setScreen({ reducedMotion });
    show(true);
    const calls: unknown[] = [];
    section().scrollIntoView = (options) => { calls.push(options); };
    const focus = section().focus.bind(section());
    section().focus = (options) => { calls.push(options); focus(options); };
    act(() => latest.show());
    expect(calls).toEqual([{ preventScroll: true }, { block: 'start', behavior }]);
    expect(document.activeElement).toBe(section());
  });

  it('stops below the sticky toolbar card however tall it is just then', () => {
    show(true);
    const card = document.body.appendChild(document.createElement('div'));
    card.setAttribute('data-tool-shell', '');
    let height = 252;
    card.getBoundingClientRect = () => new DOMRect(0, 400, 288, height);
    const margins: string[] = [];
    section().scrollIntoView = () => { margins.push(section().style.scrollMarginTop); };
    act(() => latest.show());
    height = 404; // the find bar is open
    act(() => latest.show());
    card.remove();
    expect(margins).toEqual(['calc(252px + 2rem)', 'calc(404px + 2rem)']);
  });
});
