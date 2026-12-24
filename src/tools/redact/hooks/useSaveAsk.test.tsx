import { render } from 'preact';
import { useReducer } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useSaveAsk, { type SaveAskState } from './useSaveAsk.ts';
import type { PlacesLeft } from './usePlacesLeft.ts';
import type { RedactDetails } from './useRedactDetails.ts';
import { initialRedactStateFromPreferences } from '../lib/initialRedactState.ts';
import { redactReducer, type RedactAction, type RedactState } from '../state/redactState.ts';

describe('useSaveAsk (PDK-186)', () => {
  let root: HTMLElement;
  let latest: SaveAskState;
  let state: RedactState;
  let dispatchAction: (action: RedactAction) => void;
  const said: string[] = [];
  const setAnnouncement = (message: string) => { said.push(message); dispatchAction({ type: 'ANNOUNCED', message }); };
  const show = vi.fn();
  const answerHold = vi.fn();
  const followFix = vi.fn();
  const fixed = Promise.resolve(null);
  const fixedFor: string[] = [];
  const fixHeld = (heldAs: string) => { fixedFor.push(heldAs); return fixed; };
  const left = (count: number): PlacesLeft => ({ count, ids: ['p1', 'p2', 'p3'].slice(0, count), show });

  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);
    vi.clearAllMocks();
    fixedFor.length = 0;
    said.length = 0;
  });
  afterEach(() => {
    act(() => render(null, root));
    root.remove();
  });

  function mount(given: { places?: PlacesLeft | null; held?: RedactDetails['held'] } = {}) {
    function Probe() {
      const [current, dispatch] = useReducer(redactReducer, undefined, initialRedactStateFromPreferences);
      state = current;
      dispatchAction = dispatch;
      latest = useSaveAsk({ state: current, dispatch, setAnnouncement, left: given.places ?? null, exp: { answerHold }, finish: { followFix }, details: { held: given.held ?? null, fixHeld } });
      return null;
    }
    act(() => render(<Probe />, root));
  }

  const press = (save: (...args: string[]) => void, action: 'download' | 'share' | 'handoff' = 'download', ...args: string[]) => (
    act(() => latest.first({ action, at: 'toolbar' }, save)(...args))
  );
  /** A copy the check stopped over a bookmark. */
  const heldOverBookmark = (wrong = false) => ({
    action: 'download', wrong,
    outcome: { results: [{ term: { label: 'Dana' }, findings: [{ kind: 'in-place', place: 'bookmark', text: 'Dana', placeIndex: 0 }] }] },
    fix: { counts: { places: 1, covers: 0, pieces: 0 } },
  }) as unknown as RedactDetails['held'];

  it('saves at once, with what it was given, when nothing is left', () => {
    mount();
    const save = vi.fn();
    press(save, 'handoff', 'compress');
    expect(save.mock.calls).toEqual([['compress']]);
    expect(state.asking).toBeNull();
    expect(latest.ask).toBeNull();
  });

  it('asks before the save when places are left, and says so once', () => {
    mount({ places: left(3) });
    const save = vi.fn();
    press(save);
    expect(save).not.toHaveBeenCalled();
    expect(state.asking).toEqual({ action: 'download', at: 'toolbar' });
    expect(latest.ask).toMatchObject({ text: 'Still in 3 other places', at: 'toolbar', help: { label: 'Show me' }, anyway: { label: 'Download anyway' } });
    act(() => dispatchAction({ type: 'ANNOUNCED', message: 'other' }));
    expect(said).toEqual(['Still in 3 other places.']);
  });

  it.each([['share', 'Share anyway'], ['handoff', 'Use it anyway']] as const)('names the way on for %s, and counts one place as one', (action, label) => {
    mount({ places: left(1) });
    press(vi.fn(), action);
    expect(latest.ask).toMatchObject({ text: 'Still in 1 other place', anyway: { label } });
  });

  it('lets the places go and saves once on the way on', () => {
    mount({ places: left(3) });
    const save = vi.fn();
    press(save, 'handoff', 'compress');
    act(() => latest.ask!.anyway.press());
    expect(state.skippedPlaces).toEqual(['p1', 'p2', 'p3']);
    expect(state.asking).toBeNull();
    expect(save.mock.calls).toEqual([['compress']]);
  });

  it('shows the next place without saving', () => {
    mount({ places: left(3) });
    const save = vi.fn();
    press(save);
    act(() => latest.ask!.help!.press());
    expect(show).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });

  it('saves nothing when the question is closed', () => {
    mount({ places: left(3) });
    const save = vi.fn();
    press(save);
    act(() => latest.ask!.close());
    expect(state.asking).toBeNull();
    expect(latest.ask).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it('asks about a copy held over a bookmark, and each button answers the hold', () => {
    mount({ held: heldOverBookmark() });
    expect(latest.ask).toMatchObject({ text: 'Still in a bookmark', at: 'page', help: { label: 'Remove it' }, anyway: { label: 'Download anyway' } });
    expect(said).toEqual(['Still in a bookmark.']);
    act(() => latest.ask!.help!.press());
    expect(followFix).toHaveBeenCalledTimes(1);
    expect(fixedFor).toEqual(['download']);
    act(() => latest.ask!.anyway.press());
    act(() => latest.ask!.close());
    expect(answerHold.mock.calls).toEqual([[{ kind: 'fix', result: fixed }], [{ kind: 'anyway' }], [{ kind: 'stale' }]]);
  });

  it('asks about a held copy where the save was pressed, whichever save it was', () => {
    const places = { held: null as RedactDetails['held'] };
    mount(places);
    act(() => latest.first({ action: 'share', at: 'toolbar' }, vi.fn())());
    places.held = heldOverBookmark();
    act(() => dispatchAction({ type: 'ANNOUNCED', message: 'held' }));
    expect(latest.ask?.at).toBe('toolbar');
  });

  it('going ahead over a held copy lets its places go for good', () => {
    mount({ held: heldOverBookmark() });
    act(() => latest.ask!.anyway.press());
    expect(state.skippedPlaces).toHaveLength(1);
    act(() => latest.ask!.close());
    expect(state.skippedPlaces).toHaveLength(1);
  });

  it.each([
    ['its ×', () => latest.ask!.close()],
    ['Escape', () => dispatchAction({ type: 'ESCAPED' })],
  ] as const)('says the question again when it is asked again after %s', (_way, leave) => {
    mount({ places: left(3) });
    press(vi.fn());
    act(leave);
    press(vi.fn());
    // An unchanged status line is not read out, so it is emptied when the question goes.
    expect(said).toEqual(['Still in 3 other places.', '', 'Still in 3 other places.']);
  });

  it('leaves what was said since the question alone', () => {
    mount({ places: left(3) });
    press(vi.fn());
    act(() => { dispatchAction({ type: 'ANNOUNCED', message: 'Saving' }); dispatchAction({ type: 'ESCAPED' }); });
    expect(state.view.announcement).toBe('Saving');
  });

  it('asks nothing about a copy that came out wrong', () => {
    mount({ held: heldOverBookmark(true) });
    expect(latest.ask).toBeNull();
    expect(said).toEqual([]);
  });
});
