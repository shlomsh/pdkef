import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import usePageActions from './usePageActions.ts';
import { MAX_PAGE_ACTIONS } from '../lib/pageActions.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { resetSinkForTests } from '#lib/telemetry/analyticsSink.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../../../test/support/beaconRecorder.ts';
import { eventsFrom, SINK_HOST } from '../../../test/support/sinkEvents.ts';

const PAGE = `
  <a id="logo" href="/">PDkef</a>
  <div id="app"><label><span id="label">Choose file</span><input type="file" data-file-input></label><button data-practice-open>Try</button></div>
  <section data-redact-story><button class="rs-watch"></button><button class="rs-switch"><i id="knob"></i></button></section>
  <section aria-labelledby="rating-board-heading"><button id="next">Next</button></section>
  <section aria-labelledby="questions">
    <details class="faq-item"><summary>One</summary></details><details class="faq-item"><summary id="second">Two</summary></details>
  </section>
  <section aria-labelledby="more-tools-heading"><a id="unlock" href="/unlock/?a=1#b">Unlock</a><a id="away" href="https://example.com/x">x</a></section>`;

describe('usePageActions', () => {
  let root: HTMLElement;
  let rec: BeaconRecorder;
  let scroll: (selector: string, isIntersecting?: boolean) => void;

  function Probe({ file }: { file: boolean }) {
    usePageActions(file);
    return null;
  }
  const show = (file = false) => act(() => render(<Probe file={file} />, root));
  const visibility = (value: 'hidden' | 'visible') => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a real tab switch does not exist in jsdom; restoreAllMocks undoes it
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(value);
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
  const all = async () => eventsFrom(await rec.bodies()).map(({ name, properties: { tool, order: _order, ...rest } }) => {
    expect([name, tool]).toEqual(['tool_page_action', 'redact']);
    return rest;
  });
  /** What came after the page said it opened. */
  const sent = async () => (await all()).slice(1);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['performance'] });
    vi.stubEnv('PUBLIC_ANALYTICS_HOST', SINK_HOST);
    vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
    resetSinkForTests();
    setReportingEnabledForTests(true);
    rec = installBeaconRecorder();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no IntersectionObserver and no layout for one to watch
    vi.stubGlobal('IntersectionObserver', class {
      watched = new Set<Element>();
      constructor(tell: (entries: { target: Element; isIntersecting: boolean }[]) => void) {
        scroll = (selector, isIntersecting = true) => {
          const target = document.querySelector(selector)!;
          if (this.watched.has(target)) tell([{ target, isIntersecting }]);
        };
      }
      observe(el: Element) { this.watched.add(el); }
      unobserve(el: Element) { this.watched.delete(el); }
      disconnect() { this.watched.clear(); }
    });
    document.body.innerHTML = PAGE;
    document.addEventListener('click', stay);
    root = document.createElement('div');
  });
  // jsdom cannot follow a link.
  const stay = (event: Event) => { if ((event.target as Element).closest('a')) event.preventDefault(); };
  afterEach(() => {
    act(() => render(null, root));
    document.removeEventListener('click', stay);
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('data-draft-hint');
    document.documentElement.removeAttribute('data-handoff-pending');
    document.documentElement.removeAttribute('data-first-screen');
    rec.restore();
    setReportingEnabledForTests(false);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it.each([[null, 'none'], ['data-draft-hint', 'saved'], ['data-handoff-pending', 'handoff']])('says whether a file comes by itself: %s is %s', async (mark, file) => {
    if (mark) document.documentElement.setAttribute(mark, '1');
    show();
    expect(await all()).toEqual([{ action: 'open_page', file }]);
  });

  it('says which first screen shows, while two are compared', async () => {
    document.documentElement.setAttribute('data-first-screen', 'device');
    show();
    expect(await all()).toEqual([{ action: 'open_page', file: 'none', first_screen: 'device' }]);
  });

  it('says how long the page was in view each time it is left, time away not counted', async () => {
    show();
    vi.advanceTimersByTime(7000);
    visibility('hidden');
    vi.advanceTimersByTime(60_000);
    visibility('visible');
    vi.advanceTimersByTime(3000);
    visibility('hidden');
    expect(await sent()).toEqual([{ action: 'hide_page', seen: 7 }, { action: 'show_page' }, { action: 'hide_page', seen: 10 }]);
  });

  it('says each part once, when it is reached', async () => {
    show();
    scroll('[data-redact-story]', false);
    scroll('[data-redact-story]');
    scroll('[aria-labelledby="rating-board-heading"]');
    scroll('[data-redact-story]');
    expect(await sent()).toEqual([{ action: 'see_section', section: 'in_flight' }, { action: 'see_section', section: 'ratings' }]);
  });

  it('says which button was pressed and where, once for each press', async () => {
    show();
    for (const at of ['#label', '[data-practice-open]', '.rs-watch', '#knob', '#next', '#logo']) click(at);
    expect(await sent()).toEqual([
      { action: 'press', button: 'choose_file', section: 'elsewhere' },
      { action: 'press', button: 'practice', section: 'elsewhere' },
      { action: 'press', button: 'watch_demo', section: 'in_flight' },
      { action: 'press', button: 'go_offline', section: 'in_flight' },
      { action: 'press', button: 'browse_ratings', section: 'ratings' },
      { action: 'press', button: 'open_link', section: 'elsewhere', to: '/' },
    ]);
  });

  it('says which question was opened, and nothing when it is closed', async () => {
    show();
    click('#second');
    document.querySelector('#second')!.parentElement!.setAttribute('open', '');
    click('#second');
    expect(await sent()).toEqual([{ action: 'press', button: 'open_question', section: 'questions', question: 2 }]);
  });

  it('names a page of ours a link opens, without its query, and never another site', async () => {
    show();
    click('#unlock');
    click('#away');
    expect((await sent()).map(({ to }) => to)).toEqual(['/unlock/', 'other_site']);
  });

  it('says nothing once a file is open', async () => {
    show();
    show(true);
    scroll('[data-redact-story]');
    click('#next');
    visibility('hidden');
    expect(await sent()).toEqual([]);
  });

  it('stops at its cap', async () => {
    show();
    for (let i = 0; i < MAX_PAGE_ACTIONS + 5; i += 1) click('#next');
    expect(await sent()).toHaveLength(MAX_PAGE_ACTIONS - 1);
  });
});
