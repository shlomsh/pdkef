import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { resetUsageEventsForTests } from '#lib/telemetry/productAnalytics.ts';
import { toolVideos } from '../data/toolVideos.js';
import { eventsFrom, SINK_HOST } from '../test/support/sinkEvents.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../test/support/beaconRecorder.ts';
import VideoOffer from './VideoOffer.tsx';

const video = toolVideos.redact;

describe('VideoOffer', () => {
  let container: HTMLElement;
  let rec: BeaconRecorder;
  beforeEach(() => {
    vi.stubEnv('PUBLIC_ANALYTICS_HOST', SINK_HOST);
    vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
    resetUsageEventsForTests();
    setReportingEnabledForTests(true);
    rec = installBeaconRecorder();
    container = document.createElement('div');
    document.body.appendChild(container);
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    rec.restore();
    setReportingEnabledForTests(false);
    vi.unstubAllEnvs();
  });

  const mount = (place: 'start' | 'tip') => {
    act(() => render(<VideoOffer video={video} place={place} tool="redact" />, container));
    return container.querySelector<HTMLButtonElement>(`[data-video-offer="${place}"]`)!;
  };
  const frame = () => document.querySelector('iframe');
  const close = () => document.querySelector<HTMLButtonElement>(`dialog [aria-label="${video.offer.close}"]`)!;

  it('loads nothing before a press, and a press makes the frame', () => {
    const button = mount('start');
    expect(frame()).toBeNull();
    expect(document.querySelector('dialog')).toBeNull();
    // One of the two shows, by width.
    expect([...button.querySelectorAll('[data-width]')].map((words) => words.textContent)).toEqual([`${video.offer.start} ${video.length}`, video.offer.short]);
    act(() => { button.click(); });
    expect(frame()!.getAttribute('src')).toBe(video.embed);
    expect(frame()!.getAttribute('title')).toBe(video.label);
    expect(frame()!.getAttribute('allow')).toContain('autoplay');
  });

  it.each([
    ['Close', () => close().click()],
    ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
    ['the backdrop', () => document.querySelector<HTMLDialogElement>('dialog')!.click()],
  ])('%s removes the frame and returns focus to the button', (_name, leave) => {
    const button = mount('tip');
    expect(button.textContent).toBe(`${video.offer.tip}, ${video.length}`);
    act(() => { button.click(); });
    close().focus();
    act(() => { leave(); });
    expect(frame()).toBeNull();
    expect(document.querySelector('dialog')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it.each(['start', 'tip'] as const)('sends one event for a press (%s)', async (place) => {
    const button = mount(place);
    expect(rec.calls).toHaveLength(0);
    act(() => { button.click(); });
    act(() => { close().click(); });
    expect(eventsFrom(await rec.bodies())).toEqual([{ name: 'tool_video_played', properties: { tool: 'redact', place, first: true } }]);
    expect(rec.urls().every((url) => url.startsWith(SINK_HOST))).toBe(true);
  });
});
