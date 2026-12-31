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
  const savedAgain: string[] = [];
  const fixSaved = (mode: string) => { savedAgain.push(mode); return fixed; };
  const fixHeld = (heldAs: string) => { fixedFor.push(heldAs); return fixed; };
  const left = (count: number): PlacesLeft => ({ count, ids: ['p1', 'p2', 'p3'].slice(0, count), show });

  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);
    vi.clearAllMocks();
    fixedFor.length = 0;
    savedAgain.length = 0;
    said.length = 0;
  });
  afterEach(() => {
    act(() => render(null, root));
    root.remove();
  });

  function mount(given: { places?: PlacesLeft | null; placesNow?: PlacesLeft | null; held?: RedactDetails['held']; wordsInSaved?: RedactDetails['wordsInSaved']; uncounted?: 'all' | [] } = {}) {
    function Probe() {
      const [current, dispatch] = useReducer(redactReducer, undefined, initialRedactStateFromPreferences);
      state = current;
      dispatchAction = dispatch;
      latest = useSaveAsk({ state: current, dispatch, setAnnouncement, left: given.places ?? null, leftNow: () => (given.placesNow === undefined ? given.places ?? null : given.placesNow), uncounted: given.uncounted ?? [], exp: { answerHold }, finish: { followFix }, details: { held: given.held ?? null, fixHeld, wordsInSaved: given.wordsInSaved ?? null, fixSaved } });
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
    outcome: { results: [{ term: { label: 'Dana' }, findings: [{ kind: 'in-place', place: 'bookmark', text: 'Dana', placeIndex: 0 }] }], unsolidPages: [], context: { boxes: [] } },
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

  it('asks before the copy goes to the next tool when places are left, and says so once', () => {
    mount({ places: left(3) });
    const save = vi.fn();
    press(save, 'handoff');
    expect(save).not.toHaveBeenCalled();
    expect(state.asking).toEqual({ action: 'handoff', at: 'toolbar' });
    expect(latest.ask).toMatchObject({ text: 'Still in 3 other places', at: 'toolbar', help: { label: 'Show me' }, anyway: { label: 'Use it anyway' } });
    act(() => dispatchAction({ type: 'ANNOUNCED', message: 'other' }));
    expect(said).toEqual(['Still in 3 other places.']);
  });

  it('goes on with the save that was pressed, where another hand-off is beside it (Drive and the next tools)', () => {
    mount({ places: left(1) });
    const [drive, chip] = [vi.fn(), vi.fn()];
    let pressDrive = () => {};
    act(() => {
      pressDrive = latest.first({ action: 'handoff', at: 'toolbar', to: 'drive' }, drive);
      latest.first({ action: 'handoff', at: 'toolbar' }, chip);
    });
    act(() => pressDrive());
    act(() => latest.ask!.anyway!.press());
    expect(drive).toHaveBeenCalledTimes(1);
    expect(chip).not.toHaveBeenCalled();
  });

  it('goes by the marks as they are at the press, not by the last count', () => {
    mount({ places: null, placesNow: left(1) });
    const save = vi.fn();
    press(save, 'handoff');
    expect(save).not.toHaveBeenCalled();
    expect(state.asking).not.toBeNull();
    act(() => render(null, root));
    mount({ places: left(1), placesNow: null });
    press(save, 'handoff');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('counts one place as one', () => {
    mount({ places: left(1) });
    press(vi.fn(), 'handoff');
    expect(latest.ask).toMatchObject({ text: 'Still in 1 other place' });
  });

  describe('after a download or a share, which never wait', () => {
    const copy = () => ({ blob: new Blob(['pdf']), name: 'a.pdf' });
    const saved = () => act(() => {
      dispatchAction({ type: 'EXPORT_STARTED', announcement: '' });
      dispatchAction({ type: 'EXPORT_MADE', copy: copy() });
      dispatchAction({ type: 'EXPORT_DELIVERED', announcement: 'Saved.' });
    });
    const inBookmark = (places = 1) => ({ outcome: heldOverBookmark()!.outcome, fix: { places, covers: 0, pieces: 0 } }) as RedactDetails['wordsInSaved'];

    it.each(['download', 'share'] as const)('%s saves at once with places left, and the note comes with the saved file', (action) => {
      mount({ places: left(3) });
      const save = vi.fn();
      press(save, action);
      expect(save).toHaveBeenCalledTimes(1);
      expect(latest.ask).toBeNull();
      saved();
      expect(latest.ask).toMatchObject({ text: 'Still in 3 other places', at: 'toolbar', help: { label: 'Show me' }, anyway: null });
      expect(said, 'after what was said about the save').toEqual(['Saved. Still in 3 other places.']);
      expect(latest.told).toBe(true);
      expect(state.skippedPlaces).toEqual([]);
    });

    it('Show me goes to the next place and takes the note away', () => {
      mount({ places: left(3) });
      press(vi.fn());
      saved();
      act(() => latest.ask!.help!.press());
      expect(show).toHaveBeenCalledTimes(1);
      expect(latest.ask).toBeNull();
    });

    it('closed, it is gone for that file, and back with the next one', () => {
      mount({ places: left(3) });
      press(vi.fn());
      saved();
      act(() => latest.ask!.close());
      expect(latest.ask).toBeNull();
      press(vi.fn());
      saved();
      expect(latest.ask).not.toBeNull();
    });

    it('goes with the next edit', () => {
      mount({ places: left(3) });
      press(vi.fn());
      saved();
      act(() => dispatchAction({ type: 'EXPORT_OUTDATED', announcement: '' }));
      expect(latest.ask).toBeNull();
    });

    it('says what the check found, and Remove it saves another copy the same way', () => {
      mount({ wordsInSaved: inBookmark() });
      press(vi.fn(), 'share');
      saved();
      expect(latest.ask).toMatchObject({ text: 'Still in a bookmark', help: { label: 'Remove it' }, anyway: null });
      act(() => latest.ask!.help!.press());
      expect(followFix).toHaveBeenCalledTimes(1);
      expect(savedAgain).toEqual(['share']);
    });

    it('has only its × where nothing here can take the words out', () => {
      mount({ wordsInSaved: inBookmark(0) });
      press(vi.fn());
      saved();
      expect(latest.ask).toMatchObject({ help: null, anyway: null });
    });

    it('says what the check found beside what is left on the pages, with a way out for each', () => {
      mount({ places: left(2), wordsInSaved: inBookmark() });
      press(vi.fn());
      saved();
      expect(latest.ask).toMatchObject({ text: 'Still in 2 other places. Still in a bookmark', help: { label: 'Show me' }, fix: { label: 'Remove it' } });
      act(() => latest.ask!.fix!.press());
      expect(savedAgain).toEqual(['download']);
    });

    it('comes to a clear screen, and goes when a box is picked', () => {
      mount({ places: left(1) });
      act(() => dispatchAction({ type: 'BOX_SELECTED', id: 'b1' }));
      press(vi.fn());
      saved();
      expect(state.selection.selectedBoxId).toBeNull();
      expect(latest.ask).not.toBeNull();
      act(() => dispatchAction({ type: 'BOX_SELECTED', id: 'b1' }));
      expect(latest.ask).toBeNull();
      expect(state.selection.selectedBoxId).toBe('b1');
    });

    it('goes by the check alone when the words were read too late to count', () => {
      mount({ places: left(2), wordsInSaved: inBookmark(), uncounted: 'all' });
      press(vi.fn());
      saved();
      expect(latest.ask).toMatchObject({ text: 'Still in a bookmark' });
    });

    it('a question for the next tool is read out over it, and closed leaves the note as it was', () => {
      mount({ places: left(1) });
      press(vi.fn());
      saved();
      press(vi.fn(), 'handoff');
      expect(latest.ask).toMatchObject({ anyway: { label: 'Use it anyway' } });
      expect(said.at(-1)).toBe('Still in 1 other place.');
      act(() => latest.ask!.close());
      expect(latest.ask).toMatchObject({ text: 'Still in 1 other place', anyway: null });
    });

    it('says nothing about a clean copy, or one that went to the next tool', () => {
      mount();
      press(vi.fn());
      saved();
      expect(latest.ask).toBeNull();
      expect(latest.told).toBe(false);
      act(() => render(null, root));
      mount({ places: left(1) });
      press(vi.fn(), 'handoff');
      act(() => latest.ask!.anyway!.press());
      saved();
      expect(latest.ask).toBeNull();
    });
  });

  it('lets the places go and saves once on the way on', () => {
    mount({ places: left(3) });
    const save = vi.fn();
    press(save, 'handoff', 'compress');
    act(() => latest.ask!.anyway!.press());
    expect(state.skippedPlaces).toEqual(['p1', 'p2', 'p3']);
    expect(state.asking).toBeNull();
    expect(save.mock.calls).toEqual([['compress']]);
  });

  it('shows the next place without saving', () => {
    mount({ places: left(3) });
    const save = vi.fn();
    press(save, 'handoff');
    act(() => latest.ask!.help!.press());
    expect(show).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });

  it('saves nothing when the question is closed', () => {
    mount({ places: left(3) });
    const save = vi.fn();
    press(save, 'handoff');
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
    act(() => latest.ask!.anyway!.press());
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
    act(() => latest.ask!.anyway!.press());
    expect(state.skippedPlaces).toHaveLength(1);
    act(() => latest.ask!.close());
    expect(state.skippedPlaces).toHaveLength(1);
  });

  it.each([
    ['its ×', () => latest.ask!.close()],
    ['Escape', () => dispatchAction({ type: 'ESCAPED' })],
  ] as const)('says the question again when it is asked again after %s', (_way, leave) => {
    mount({ places: left(3) });
    press(vi.fn(), 'handoff');
    act(leave);
    press(vi.fn(), 'handoff');
    // An unchanged status line is not read out, so it is emptied when the question goes.
    expect(said).toEqual(['Still in 3 other places.', '', 'Still in 3 other places.']);
  });

  it('leaves what was said since the question alone', () => {
    mount({ places: left(3) });
    press(vi.fn(), 'handoff');
    act(() => { dispatchAction({ type: 'ANNOUNCED', message: 'Saving' }); dispatchAction({ type: 'ESCAPED' }); });
    expect(state.view.announcement).toBe('Saving');
  });

  it('asks nothing about a copy that came out wrong', () => {
    mount({ held: heldOverBookmark(true) });
    expect(latest.ask).toBeNull();
    expect(said).toEqual([]);
  });
});
