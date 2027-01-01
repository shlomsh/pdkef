import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { noteEvent } from '#lib/telemetry/timeline.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../../test/support/beaconRecorder.ts';
import ErrorMessage from '../ErrorMessage.tsx';
import { resetErrorsForTests } from './FeedbackInError.tsx';

describe('private feedback (PDK-299)', () => {
  let container: HTMLElement;
  let beacons: BeaconRecorder;
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    resetErrorsForTests();
    setReportingEnabledForTests(true);
    beacons = installBeaconRecorder();
    container = document.body.appendChild(document.createElement('div'));
  });
  afterEach(() => {
    render(null, container);
    container.remove();
    beacons.restore();
    setReportingEnabledForTests(false);
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.documentElement.lang = '';
    history.replaceState(null, '', '/');
  });
  const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;
  const press = (text: string) => act(() => button(text).click());
  const write = (words: string) => act(() => {
    const box = document.querySelector<HTMLTextAreaElement>('textarea')!;
    box.value = words;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });

  describe('from an error', () => {
    const fail = (props: object = {}) => {
      noteEvent('!TypeError@export');
      history.replaceState(null, '', '/sign/');
      act(() => render(<ErrorMessage {...props}>It stopped.</ErrorMessage>, container));
    };

    it('sends a problem without words, says thank you, and shows what goes with it first', async () => {
      fail();
      press('Tell the team what happened');
      expect(document.querySelector<HTMLDialogElement>('dialog')?.open).toBe(true);
      const log = document.querySelector<HTMLDetailsElement>('details')!;
      expect(log.open).toBe(false);
      expect(log.querySelector('summary')?.textContent).toBe('Error log, sent with your message');
      expect(log.querySelector('pre')?.textContent).toMatch(/0:0\d {2}ERROR TypeError@export\n[^]*tool=sign moment=error\n.*screen=/);
      expect(document.body.textContent).toContain('Never your file, its name or its words.');
      press('Send to the team');
      expect(document.body.textContent).toContain('try again tomorrow');
      const [sent] = (await beacons.bodies()) as { name: string; properties: object }[];
      expect(sent).toMatchObject({ name: 'feedback', properties: { kind: 'problem', tool: 'sign', moment: 'error' } });
    });

    it('keeps its keys from the page behind it', () => {
      const behind = vi.fn();
      addEventListener('keydown', behind);
      fail();
      press('Tell the team what happened');
      document.querySelector('#feedback-title')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
      removeEventListener('keydown', behind);
      expect(behind).not.toHaveBeenCalled();
    });

    it('invites by itself only when a later try fails too, and any of the ways out closes it', async () => {
      const again = async (props: object) => {
        fail(props);
        expect(document.querySelector('dialog')).toBeNull();
        act(() => render(null, container));
        await act(async () => { vi.advanceTimersByTime(2000); });
      };
      await again({}); // a file that did not open says nothing of the job
      await again({ job: true });
      fail({ job: true });
      expect(document.querySelector('dialog')?.textContent).toContain('this keeps going wrong');
      act(() => document.querySelector('dialog')!.click());
      expect(document.querySelector('dialog')).toBeNull();
      expect(beacons.calls).toHaveLength(0);
    });

    it('does not take one failure drawn in another place for a second one', () => {
      fail({ job: true });
      act(() => { vi.advanceTimersByTime(5000); });
      act(() => render(<section><ErrorMessage job>It stopped.</ErrorMessage></section>, container));
      expect(document.querySelector('dialog')).toBeNull();
    });

    it('keeps the words of a form closed by a stray click outside', () => {
      fail();
      press('Tell the team what happened');
      write('It stops at page two');
      act(() => document.querySelector('dialog')!.click());
      expect(document.querySelector('dialog')).toBeNull();
      press('Tell the team what happened');
      expect(document.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('It stops at page two');
      press('Send to the team');
      press('Done');
    });

    it('is drawn outside the error, which a screen reader would read out again', () => {
      fail();
      press('Tell the team what happened');
      expect(document.querySelector('dialog')?.closest('[role=alert]')).toBeNull();
    });

    it('asks for words with an idea, and keeps them when it could not be sent', () => {
      fail();
      press('Tell the team what happened');
      press('An idea');
      expect(button('Send to the team').disabled).toBe(true);
      write('Dark mode');
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser that reports it is offline cannot be put in that state on cue
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      press('Send to the team');
      expect(document.querySelector('dialog [role=alert]')?.textContent).toContain("didn't go through");
      expect(document.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('Dark mode');
    });

    it('is not offered in the offline line, or when the person only has to type something again', () => {
      fail({ title: '' });
      expect(document.querySelector('button')).toBeNull();
      fail({ ownFault: true });
      expect(document.querySelector('button')).toBeNull();
    });

    it('speaks the language of the page', () => {
      document.documentElement.lang = 'he';
      fail();
      expect(button('לספר לצוות מה קרה')).toBeDefined();
    });
  });
});
