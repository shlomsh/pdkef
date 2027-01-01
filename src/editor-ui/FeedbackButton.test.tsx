import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { installBeaconRecorder } from '../test/support/beaconRecorder.ts';
import FeedbackButton from './FeedbackButton.tsx';

describe('FeedbackButton (PDK-299)', () => {
  const container = document.body.appendChild(document.createElement('div'));
  const beacons = installBeaconRecorder();
  afterEach(() => {
    act(() => render(null, container));
    beacons.restore();
    setReportingEnabledForTests(false);
  });

  it('opens the private form, sends nothing until Send, and says it came from the button', async () => {
    setReportingEnabledForTests(true);
    act(() => render(<FeedbackButton tool="highlight-pdf" />, container));
    act(() => container.querySelector<HTMLButtonElement>('[data-feedback-button]')!.click());
    const box = document.querySelector<HTMLTextAreaElement>('dialog textarea')!;
    expect(beacons.calls).toHaveLength(0);
    // It starts on "A problem" without the sorry, and here it takes words to send one.
    expect(document.querySelector('dialog [aria-pressed="true"]')?.textContent).toBe('A problem');
    expect(document.querySelector('#feedback-title')?.textContent).toBe("We're early and learning");
    expect(document.querySelector<HTMLButtonElement>('dialog [type="submit"]')!.disabled).toBe(true);
    act(() => { box.value = 'More colours'; box.dispatchEvent(new Event('input', { bubbles: true })); });
    act(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Send to the team')!.click());
    const [sent] = (await beacons.bodies()) as { properties: object }[];
    expect(sent.properties).toMatchObject({ kind: 'problem', tool: 'highlight-pdf', moment: 'button', words: 'More colours' });
    act(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Done')!.click());
    expect(document.querySelector('dialog')).toBeNull();
  });
});
