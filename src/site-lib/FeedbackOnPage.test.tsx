import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../test/support/beaconRecorder.ts';
import FeedbackOnPage from './FeedbackOnPage.tsx';

let container: HTMLElement;
let beacons: BeaconRecorder;
beforeEach(() => {
  setReportingEnabledForTests(true);
  beacons = installBeaconRecorder();
  container = document.body.appendChild(document.createElement('div'));
});
afterEach(() => {
  render(null, container);
  container.remove();
  beacons.restore();
  setReportingEnabledForTests(false);
  vi.restoreAllMocks();
});
const send = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Send to the team')!;
const open = (from: string) => {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no way to arrive from another page
  vi.spyOn(document, 'referrer', 'get').mockReturnValue(from);
  act(() => render(<FeedbackOnPage problem={{ lead: 'Sorry.', label: 'What happened, and in which tool?' }} home="/" />, container));
};

it.each([
  ['a tool of ours', `${location.origin}/he/redact/`, 'redact'],
  ['another page of ours', `${location.origin}/contact/`, 'site'],
  ['another site', 'https://example.com/redact/', 'site'],
  ['nowhere', '', 'site'],
])('says which tool it is about, coming from %s, and asks for words', async (_, from, tool) => {
  open(from);
  expect(container.textContent).toContain('What happened, and in which tool?');
  expect(container.textContent).not.toContain('Not now');
  expect(send().disabled).toBe(true);
  act(() => {
    const box = container.querySelector<HTMLTextAreaElement>('textarea')!;
    box.value = 'It stopped';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => send().click());
  expect(container.querySelector('h2')?.textContent).toBe('Thank you for taking the time');
  const [sent] = (await beacons.bodies()) as object[];
  expect(sent).toMatchObject({ name: 'feedback', properties: { kind: 'problem', tool, moment: 'page', words: 'It stopped' } });
});
