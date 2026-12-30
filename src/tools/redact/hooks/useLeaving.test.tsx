// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../../../test/support/beaconRecorder.ts';
import { setScreen } from '../../../test/support/screen.ts';
import { englishLeavingMessages as t } from '../lib/leaving/messages.ts';
import { ASKED_KEY } from '../lib/leaving/leaving.ts';
import LeavingStrip from '../components/LeavingStrip.tsx';
import type { RedactElement } from '../lib/redactElements.ts';
import type { RedactAction, RedactState } from '../state/redactState.ts';
import useLeaving, { QUIET_MS, THANKS_MS, type Leaving } from './useLeaving.ts';
import useRedactState from './useRedactState.ts';

const box = (id: string) => ({ id, pageIndex: 0, type: 'blur', left: 1, top: 1, width: 5, height: 5 }) as RedactElement;

let root: HTMLElement;
let recorder: BeaconRecorder;
let state: RedactState;
let dispatch: (action: RedactAction) => void;
let leaving: Leaving;
let noted: string[];

const step = (...steps: RedactAction[]) => act(() => { for (const one of steps) dispatch(one); });
const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const open = (elements: RedactElement[], name = 'a.pdf') => step(
  { type: 'FILE_INITIALIZED', file: new File(['x'], name), restored: false, elements, past: [], carried: {}, brush: state.tool.brush, activeColor: '#fff', activeBlurStrength: state.tool.activeBlurStrength } as RedactAction,
  { type: 'DOCUMENT_READY', pdfDocument: null as never, numPages: 1 },
  { type: 'FILE_LOADED' },
);
const emptyIt = () => step({ type: 'EDIT_COMMITTED', edit: { kind: 'remove', ids: new Set(state.edits.elements.map(({ id }) => id)) }, entry: null } as unknown as RedactAction);
const mouseOut = (at: MouseEventInit) => act(() => { document.documentElement.dispatchEvent(new MouseEvent('mouseleave', at)); });
const button = (label: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === label)!;
const press = (label: string) => act(() => button(label).click());
const type = (words: string) => act(() => {
  const area = root.querySelector<HTMLTextAreaElement>('textarea')!;
  area.value = words;
  area.dispatchEvent(new Event('input', { bubbles: true }));
});

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  act(() => document.body.focus());
  setReportingEnabledForTests(true);
  recorder = installBeaconRecorder();
  noted = [];
  root = document.createElement('div');
  document.body.append(root);
  function Probe() {
    const kit = useRedactState();
    state = kit.state;
    dispatch = (action) => {
      if (action.type === 'NOTED') noted.push('answer' in action.did ? `${action.did.action} ${action.did.answer}` : action.did.action);
      kit.dispatch(action);
    };
    leaving = useLeaving({ state, dispatch, setAnnouncement: () => {} });
    return <LeavingStrip leaving={leaving} />;
  }
  act(() => render(<Probe />, root));
});
afterEach(() => {
  act(() => render(null, root));
  root.remove();
  recorder.restore();
  setReportingEnabledForTests(false);
  vi.useRealTimers();
});

describe('the question to someone about to leave', () => {
  it('comes a quiet while after the last mark was taken away, and any press starts the wait again', () => {
    open([box('a')]);
    emptyIt();
    pass(QUIET_MS - 1);
    act(() => { window.dispatchEvent(new Event('pointerdown')); });
    pass(QUIET_MS - 1);
    expect(leaving.step).toBeNull();
    pass(1);
    expect(leaving.step).toBe('question');
    expect(noted).toEqual(['see_question']);
  });

  it('never comes to someone who marked nothing, opened another file, or is about to draw', () => {
    open([]);
    pass(QUIET_MS * 2);
    open([box('a')], 'b.pdf');
    open([], 'c.pdf');
    pass(QUIET_MS * 2);
    open([box('a')], 'd.pdf');
    emptyIt();
    step({ type: 'TOOL_ARMED', tool: 'blur', locked: false });
    pass(QUIET_MS * 2);
    expect(leaving.step).toBeNull();
    expect(localStorage.getItem(ASKED_KEY)).toBeNull();
  });

  it('comes as the mouse heads out of the top with marks made, not out of a side or in a drag', () => {
    open([box('a')]);
    mouseOut({ clientY: 300 });
    mouseOut({ clientY: -1, buttons: 1 });
    expect(leaving.step).toBeNull();
    mouseOut({ clientY: -1 });
    expect(leaving.step).toBe('question');
  });

  it('comes once per browser', () => {
    open([box('a')]);
    mouseOut({ clientY: -1 });
    act(() => leaving.close());
    expect(noted).toEqual(['see_question', 'close_question']);
    mouseOut({ clientY: -1 });
    expect(leaving.step).toBeNull();
  });

  it('never comes on a touch screen for a mouse, nor once a copy was taken', () => {
    setScreen({ pointer: 'coarse', hover: 'none' });
    open([box('a')]);
    mouseOut({ clientY: -1 });
    expect(leaving.step).toBeNull();
    setScreen({ pointer: 'fine', hover: 'hover' });
    step({ type: 'EXPORT_STARTED', announcement: '' }, { type: 'EXPORT_MADE', copy: { blob: new Blob(['c']), name: 'c.pdf' } } as RedactAction, { type: 'EXPORT_DELIVERED', announcement: '' });
    step({ type: 'EDIT_COMMITTED', edit: { kind: 'add', additions: [box('b')] }, entry: null } as unknown as RedactAction);
    mouseOut({ clientY: -1 });
    expect(leaving.step).toBeNull();
    emptyIt();
    pass(QUIET_MS * 2);
    expect(leaving.step).toBeNull();
  });

  it('leaves when the person picks a tool', () => {
    open([box('a')]);
    mouseOut({ clientY: -1 });
    step({ type: 'TOOL_ARMED', tool: 'blur', locked: false });
    expect(leaving.step).toBeNull();
  });

  it('waits while a dialog or a file picker is in front, and does not use up the one ask', () => {
    open([box('a')]);
    const dialog = document.body.appendChild(document.createElement('dialog'));
    dialog.setAttribute('open', '');
    emptyIt();
    pass(QUIET_MS * 2);
    expect(leaving.step).toBeNull();
    expect(localStorage.getItem(ASKED_KEY)).toBeNull();
    dialog.remove();
    pass(QUIET_MS);
    expect(leaving.step).toBe('question');
  });

  it('puts an empty box for words away when a tool is picked, and keeps one with words', () => {
    open([box('a')]);
    act(() => leaving.openFeedback());
    step({ type: 'TOOL_ARMED', tool: 'blur', locked: false });
    expect(leaving.step).toBeNull();
    step({ type: 'TOOL_DISARMED' });
    act(() => leaving.openFeedback());
    type('too light');
    step({ type: 'TOOL_ARMED', tool: 'blur', locked: false });
    expect(leaving.step).toBe('feedback');
  });

  it('is not asked of someone who already wrote, and gives the keyboard back to the button', () => {
    open([box('a')]);
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    act(() => leaving.openFeedback());
    type('too light');
    press(t.send);
    expect(document.activeElement).toBe(opener);
    opener.remove();
    pass(THANKS_MS);
    mouseOut({ clientY: -1 });
    expect(leaving.step).toBeNull();
  });

  it('takes one tap, says thank you and goes', () => {
    open([box('a')]);
    mouseOut({ clientY: -1 });
    press(t.answers.looking);
    expect(noted).toEqual(['see_question', 'answer_question looking']);
    expect(root.textContent).toContain(t.thanks);
    pass(THANKS_MS);
    expect(leaving.step).toBeNull();
  });

  it('after "It didn\'t work" sends the words alone, with nothing that ties them to a person or a file', async () => {
    open([box('a')]);
    mouseOut({ clientY: -1 });
    press(t.answers.did_not_work);
    type('  I could not move the box ');
    press(t.send);
    expect(noted).toEqual(['see_question', 'answer_question did_not_work']);
    const sent = (await recorder.bodies()).map((body) => (typeof body === 'string' ? JSON.parse(body) : body));
    expect(sent).toEqual([{ name: 'tool_words', properties: { tool: 'redact', words: 'I could not move the box' } }]);
    expect(leaving.step).toBe('thanks');
  });

  it('keeps words that are not words, or did not go out, in the box', () => {
    open([]);
    act(() => leaving.openFeedback());
    type('asdf');
    press(t.send);
    expect(leaving.problem).toBe('unclear');
    type('the blur is too light');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's navigator.onLine is always true, and the beacon reads it.
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    press(t.send);
    expect(leaving.problem).toBe('failed');
    expect(root.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('the blur is too light');
    vi.restoreAllMocks();
  });
});
