import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installBeaconRecorder, type BeaconRecorder } from '../../../test/support/beaconRecorder.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { INVITED_AT_KEY } from '#lib/telemetry/feedbackReport.ts';
import { noteSuccess } from '#lib/telemetry/success.ts';
import { setScreen } from '../../../test/support/screen.ts';
import { noteCleared } from '../lib/cleared.ts';
import type { PlainAction } from '../lib/plainActions.ts';
import DidYouKnow, { QUIET_MS } from './DidYouKnow.tsx';

describe('the "Did you know?" card', () => {
  let container: HTMLElement;
  let recorder: BeaconRecorder;
  let did: PlainAction[] = [];
  let said = '';
  const mine = new File([], 'agreement.pdf');
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    sessionStorage.clear();
    recorder = installBeaconRecorder();
    setReportingEnabledForTests(true);
    setScreen({ pointer: 'fine', hover: 'hover' });
    did = [];
    container = document.body.appendChild(document.createElement('div'));
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    setReportingEnabledForTests(false);
    recorder.restore();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const page = (file: File | null, marks = 0, busy = false) =>
    act(() => render(<DidYouKnow file={file} marks={marks} busy={busy} announce={(message) => { said = message; }} onDid={(action) => did.push(action)} />, container));
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  const press = (type: string) => act(() => { document.dispatchEvent(new Event(type)); });
  const card = () => container.querySelector('[data-did-you-know]');
  const tap = (name: string) => act(() => [...container.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!.click());
  const undoAll = (file = mine) => { page(file, 2); page(file, 0); };

  it('comes a few quiet seconds after the last mark was undone, says the file went nowhere and asks to hear from them', () => {
    undoAll();
    wait(QUIET_MS - 1);
    expect(card()).toBeNull();
    wait(1);
    expect(card()!.textContent).toContain('Your file was never sent anywhere');
    expect(card()!.textContent).toContain('love to hear from you');
    expect(card()!.textContent).not.toMatch(/Clear|Choose/);
    expect(said).toContain('Your file was never sent anywhere');
    expect(did).toEqual([{ action: 'see_did_you_know', after: 'undo', asks: true }]);
  });

  it('waits while the person is busy with the page, and a mouse held down is the next mark', () => {
    undoAll();
    wait(QUIET_MS - 1);
    press('keydown');
    wait(QUIET_MS - 1);
    press('pointerdown');
    wait(60_000);
    expect(card()).toBeNull();
    press('pointerup');
    wait(QUIET_MS);
    expect(card()).not.toBeNull();
  });

  it('goes at the next mark, and never comes twice on a device', () => {
    undoAll();
    wait(QUIET_MS);
    page(mine, 1);
    expect(card()).toBeNull();
    page(mine, 0);
    wait(60_000);
    expect(card()).toBeNull();
  });

  it.each<[string, () => void]>([
    ['no mark was ever made', () => page(mine)],
    ['marks are left', () => page(mine, 1)],
    ['a save or a question is up', () => { page(mine, 1); page(mine, 0, true); }],
    ['it is the practice letter', () => undoAll(new File([], 'PDkef practice letter.pdf'))],
    ['another file was opened instead', () => { page(mine, 1); page(new File([], 'second.pdf')); }],
    ['it is a phone', () => { setScreen({ pointer: 'coarse', hover: 'none' }); undoAll(); }],
  ])('stays away when %s', (_when, arrange) => {
    arrange();
    wait(60_000);
    expect(card()).toBeNull();
    expect(did).toEqual([]);
  });

  it('someone who got a file before is told, and not asked', () => {
    noteSuccess('download');
    undoAll();
    wait(QUIET_MS);
    expect(card()!.textContent).toContain('We never saw your file');
    expect(card()!.textContent).not.toContain('love to hear from you');
    expect(localStorage.getItem(INVITED_AT_KEY)).toBeNull();
    expect(did).toEqual([{ action: 'see_did_you_know', after: 'undo', asks: false }]);
  });

  it('comes on the empty page after Clear, on a phone too, once, and asks only once in 14 days', () => {
    setScreen({ pointer: 'coarse', hover: 'none' });
    noteCleared({ practice: false, erased: false });
    page(null);
    expect(card()!.textContent).toContain('Cleared from Redact');
    expect(card()!.textContent).toContain('love to hear from you');
    act(() => render(null, container));
    page(null);
    expect(card()).toBeNull();
    noteCleared({ practice: false, erased: false });
    act(() => render(null, container));
    page(null);
    expect(card()!.textContent).not.toContain('love to hear from you');
  });

  it('after Erase file it says so, and the practice letter is not asked about', () => {
    noteCleared({ practice: true, erased: true });
    page(null);
    expect(card()!.textContent).toContain('Erased from Redact');
    expect(card()!.textContent).not.toContain('love to hear from you');
    expect(did).toEqual([{ action: 'see_did_you_know', after: 'clear', asks: false }]);
  });

  it('goes when the next file is opened', () => {
    noteCleared({ practice: false, erased: false });
    page(null);
    page(mine);
    expect(card()).toBeNull();
  });

  const write = (text: string) => {
    const words = container.querySelector<HTMLTextAreaElement>('textarea')!;
    act(() => { words.value = text; words.dispatchEvent(new Event('input', { bubbles: true })); });
  };
  const answers = () => did.slice(1);

  it('sends as many answers as were chosen, with the words beside them, and nothing before Send', async () => {
    noteCleared({ practice: false, erased: false });
    page(null);
    for (const name of ["Unclear if it's private", 'Not easy enough', 'Not the look I wanted', "Not easy enough"]) tap(name);
    expect(container.querySelector<HTMLTextAreaElement>('textarea')!.placeholder).toBe('How should it look?');
    write('I looked for a lock');
    // A begun answer is not taken away by opening a file.
    page(mine);
    expect(answers()).toEqual([]);
    expect(await recorder.bodies()).toEqual([]);
    tap('Send to the team');
    expect(answers()).toEqual(['privacy', 'look'].map((reason) => ({ action: 'answer_did_you_know', after: 'clear', reason })));
    expect(await recorder.bodies()).toEqual([{ name: 'feedback', properties: { kind: 'thought', tool: 'redact', moment: 'leaving', words: 'I looked for a lock', facts: { privacy: 'yes', look: 'yes' }, steps: [] } }]);
    expect(card()!.textContent).toContain('Thank you, that helps. A real person reads every single message.');
    expect(document.activeElement?.getAttribute('role')).toBe('status');
  });

  it('takes an answer alone or words alone, and not nothing', async () => {
    noteCleared({ practice: false, erased: false });
    page(null);
    const send = () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(send().disabled).toBe(true);
    write('Hello');
    expect(send().disabled).toBe(false);
    write('');
    tap("I'm just looking");
    tap('Send to the team');
    expect(answers()).toEqual([{ action: 'answer_did_you_know', after: 'clear', reason: 'looking' }]);
    expect(await recorder.bodies()).toEqual([]);
    expect(card()!.textContent).not.toContain('A real person');
  });

  it('says that the X was tapped', () => {
    noteCleared({ practice: false, erased: false });
    page(null);
    tap('Close');
    expect(card()).toBeNull();
    expect(did[1]).toEqual({ action: 'tap_did_you_know', after: 'clear', button: 'close' });
  });
});
