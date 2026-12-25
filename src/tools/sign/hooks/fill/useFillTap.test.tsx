import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import useFillTap, {
  type FillMouseEvent,
  type FillPointerEvent,
  type FillTouchEvent,
  type FillTapHandlers,
  type UseFillTapOptions,
} from './useFillTap.ts';
import { FillContext, FILL_OFF, type FillContextValue } from '../../components/fill/FillContext.tsx';
import { FILL_INPUT_ATTR, FILL_KEY_ATTR } from '../../lib/fill/fillTypes.ts';
import type { ReachTarget } from '../../lib/fill/fillTypes.ts';

// jsdom has no Touch or PointerEvent constructors (same reasoning as
// tapOutsideDeselect.ts's own tests), so every event here is a plain object
// carrying only the fields useFillTap.ts actually reads, cast past TS.
function mouseEvent(overlay: HTMLElement, target: Element, clientX: number, clientY: number): FillMouseEvent {
  return {
    currentTarget: overlay,
    target,
    clientX,
    clientY,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as FillMouseEvent;
}

function pointerEvent(
  overlay: HTMLElement,
  target: Element,
  clientX: number,
  clientY: number,
  pointerType: string,
  buttons: number,
): FillPointerEvent {
  return {
    currentTarget: overlay,
    target,
    clientX,
    clientY,
    pointerType,
    buttons,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as FillPointerEvent;
}

function fakeTouch(identifier: number, clientX: number, clientY: number): Touch {
  return { identifier, clientX, clientY } as unknown as Touch;
}

function touchEvent(overlay: HTMLElement, target: Element, touches: Touch[], changedTouches: Touch[]): FillTouchEvent {
  return {
    currentTarget: overlay,
    target,
    touches,
    changedTouches,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as FillTouchEvent;
}

/** A page overlay with a realistic, stubbed rect: 1000x1000 at the viewport origin, so
 * a client point's page-percent is simply clientX/10, clientY/10 (editor.md's geometry
 * rule: jsdom's default 0x0 rect would turn every point into NaN or Infinity). */
function makeOverlay(): HTMLDivElement {
  const overlay = document.createElement('div');
  overlay.getBoundingClientRect = () => (
    { left: 0, top: 0, width: 1000, height: 1000, right: 1000, bottom: 1000, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
  );
  document.body.appendChild(overlay);
  return overlay;
}

function makeProxy(): HTMLInputElement {
  const input = document.createElement('input');
  document.body.appendChild(input);
  return input;
}

function appendFillInput(parent: HTMLElement, key: string): HTMLInputElement {
  const input = document.createElement('input');
  input.setAttribute(FILL_INPUT_ATTR, '');
  input.setAttribute(FILL_KEY_ATTR, key);
  parent.appendChild(input);
  return input;
}

/** A reach target whose default box straddles page-percent (50, 50) - the point a
 * client tap at (500, 500) lands on with makeOverlay()'s rect - so most tests need no
 * reach-tolerance arithmetic of their own. */
function target(kind: ReachTarget['kind'], key: string, box = { left: 45, top: 45, width: 10, height: 10 }): ReachTarget {
  return { kind, key, pageIndex: 0, box };
}

// Same tiny-harness pattern as useFillFocus.test.tsx: a component that calls the hook
// and stashes its result on an outer ref, rendered once inside the FillContext this
// hook reads (setAimedKey/openFreeSlot/proxyRef) via useFill().
function TapHarness({ options, apiRef }: { options: UseFillTapOptions; apiRef: { current: FillTapHandlers | null } }) {
  apiRef.current = useFillTap(options);
  return null;
}

function mount(options: UseFillTapOptions, value: FillContextValue): FillTapHandlers {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const apiRef: { current: FillTapHandlers | null } = { current: null };
  act(() => {
    render(
      <FillContext.Provider value={value}>
        <TapHarness options={options} apiRef={apiRef} />
      </FillContext.Provider>,
      host,
    );
  });
  if (!apiRef.current) throw new Error('useFillTap did not run');
  return apiRef.current;
}

/** Wires a fresh overlay, spies and handlers for one test; `overrides` replaces only
 * the UseFillTapOptions fields that test cares about (defaults: Text armed, nothing in
 * reach, not engaged, no page geometry - see fillTypes.ts and docs/sign-fill-mode.md). */
function setup(overrides: Partial<UseFillTapOptions> = {}) {
  const overlay = makeOverlay();
  const setAimedKey = vi.fn();
  const openFreeSlot = vi.fn();
  const delegate = vi.fn();
  const dismiss = vi.fn();
  const proxyInput = makeProxy();
  const options: UseFillTapOptions = {
    tool: 'text',
    targetsOf: () => [],
    pageGeometryOf: () => undefined,
    engaged: () => false,
    delegate,
    dismiss,
    ...overrides,
  };
  const handlers = mount(options, { ...FILL_OFF, enabled: true, setAimedKey, openFreeSlot, proxyRef: { current: proxyInput } });
  return { handlers, overlay, setAimedKey, openFreeSlot, delegate, dismiss, proxyInput };
}

describe('useFillTap', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('opens a free slot at the tap point when Text is armed, nothing is in reach and nothing is engaged', () => {
    const { handlers, overlay, openFreeSlot, delegate, proxyInput } = setup();

    const event = mouseEvent(overlay, overlay, 300, 400);
    handlers.onClickCapture(event, 0);

    expect(openFreeSlot).toHaveBeenCalledWith({ pageIndex: 0, x: 30, y: 40 });
    expect(document.activeElement).toBe(proxyInput);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(delegate).not.toHaveBeenCalled();
  });

  it('opening a free slot ends the selection of what was placed before it (PDK-208)', () => {
    const { handlers, overlay, dismiss, openFreeSlot } = setup({ selected: () => true });

    handlers.onMouseDown();
    handlers.onClickCapture(mouseEvent(overlay, overlay, 300, 400), 0);

    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(dismiss.mock.invocationCallOrder[0]).toBeLessThan(openFreeSlot.mock.invocationCallOrder[0]);
  });

  it('focuses a fill target within reach when Text is armed', () => {
    const { handlers, overlay, delegate } = setup({ targetsOf: () => [target('fill', 'slot:a')] });
    const fillInput = appendFillInput(overlay, 'slot:a');

    const event = mouseEvent(overlay, overlay, 500, 500);
    handlers.onClickCapture(event, 0);

    expect(document.activeElement).toBe(fillInput);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(delegate).not.toHaveBeenCalled();
  });

  it('dismisses a typing session engaged at mousedown, even though the click lands on blank area', () => {
    const { handlers, overlay, dismiss, openFreeSlot } = setup({ engaged: () => true });

    handlers.onMouseDown();
    handlers.onClickCapture(mouseEvent(overlay, overlay, 300, 400), 0);

    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(openFreeSlot).not.toHaveBeenCalled();
  });

  it('does nothing when the click target is itself a fill input: native focus takes over', () => {
    const { handlers, overlay, delegate, dismiss } = setup();
    const fillInput = appendFillInput(overlay, 'slot:a');

    const event = mouseEvent(overlay, fillInput, 500, 500);
    handlers.onClickCapture(event, 0);

    expect(delegate).not.toHaveBeenCalled();
    expect(dismiss).not.toHaveBeenCalled();
    expect(event.stopPropagation).not.toHaveBeenCalled();
  });

  // PDK-252: while typing, empty slots take taps so iOS's keyboard arrows can reach them. A finger still
  // gets what it got before: with nothing armed, only the slot being typed in is a text target.
  describe('an empty slot while typing with nothing armed', () => {
    it('a tap on another slot finishes the typing, and never focuses that slot', () => {
      const { handlers, overlay, dismiss, delegate } = setup({ tool: 'none', engaged: () => true });
      appendFillInput(overlay, 'slot-1').focus();
      const other = appendFillInput(overlay, 'slot-2');
      const touch = fakeTouch(1, 500, 500);
      handlers.onTouchStart(touchEvent(overlay, other, [touch], [touch]), 0);
      const end = touchEvent(overlay, other, [], [touch]);
      handlers.onTouchEnd(end, 0);
      expect(dismiss).toHaveBeenCalledTimes(1);
      expect(end.preventDefault).toHaveBeenCalled();
      expect(delegate).not.toHaveBeenCalled();
    });

    it('a mouse press on another slot does not focus it either, and its click finishes the typing', () => {
      const { handlers, overlay, dismiss } = setup({ tool: 'none', engaged: () => true });
      appendFillInput(overlay, 'slot-1').focus();
      const other = appendFillInput(overlay, 'slot-2');
      const down = mouseEvent(overlay, other, 500, 500);
      handlers.onMouseDown(down);
      expect(down.preventDefault).toHaveBeenCalled();
      handlers.onClickCapture(mouseEvent(overlay, other, 500, 500), 0);
      expect(dismiss).toHaveBeenCalledTimes(1);
    });

    it('a tap in the slot being typed in, or in text already placed, stays the browser\'s own', () => {
      const { handlers, overlay, dismiss } = setup({ tool: 'none', engaged: () => true });
      const typing = appendFillInput(overlay, 'slot-1');
      typing.focus();
      const element = document.createElement('div');
      element.setAttribute('data-editor-element', '');
      overlay.appendChild(element);
      const placed = appendFillInput(element, 'el:1');
      for (const input of [typing, placed]) {
        const touch = fakeTouch(1, 500, 500);
        handlers.onTouchStart(touchEvent(overlay, input, [touch], [touch]), 0);
        const end = touchEvent(overlay, input, [], [touch]);
        handlers.onTouchEnd(end, 0);
        expect(end.preventDefault).not.toHaveBeenCalled();
        const down = mouseEvent(overlay, input, 500, 500);
        handlers.onMouseDown(down);
        expect(down.preventDefault).not.toHaveBeenCalled();
      }
      expect(dismiss).not.toHaveBeenCalled();
    });
  });

  it('delegates a click inside an existing element to production, with no corrected point', () => {
    const { handlers, overlay, delegate } = setup();
    const element = document.createElement('div');
    element.setAttribute('data-editor-element', '');
    overlay.appendChild(element);

    const event = mouseEvent(overlay, element, 500, 500);
    handlers.onClickCapture(event, 0);

    expect(delegate).toHaveBeenCalledWith(event, 0, undefined, undefined);
  });

  it('a tap on an existing element still toggles a box in reach: nothing armed, mark tool', () => {
    const { handlers, overlay, delegate } = setup({ tool: 'none', targetsOf: () => [target('box', 'box:1')] });
    const element = document.createElement('div');
    element.setAttribute('data-editor-element', '');
    overlay.appendChild(element);

    const event = mouseEvent(overlay, element, 500, 500);
    handlers.onClickCapture(event, 0);

    expect(delegate).toHaveBeenCalledWith(event, 0, { pageIndex: 0, x: 50, y: 50 }, 'symbol');
  });

  it('a tap on an existing element with no box in reach is production\'s own plain path', () => {
    const { handlers, overlay, delegate } = setup({ tool: 'none' });
    const element = document.createElement('div');
    element.setAttribute('data-editor-element', '');
    overlay.appendChild(element);

    const event = mouseEvent(overlay, element, 500, 500);
    handlers.onClickCapture(event, 0);

    expect(delegate).toHaveBeenCalledWith(event, 0, undefined, undefined);
  });

  it('delegates to the box centre when Mark is armed and a tick box is in reach', () => {
    const { handlers, overlay, delegate } = setup({ tool: 'mark', targetsOf: () => [target('box', 'box:1')] });

    const event = mouseEvent(overlay, overlay, 500, 500);
    handlers.onClickCapture(event, 0);

    expect(delegate).toHaveBeenCalledWith(event, 0, { pageIndex: 0, x: 50, y: 50 }, undefined);
  });

  it('acts on a touch tap that starts and ends at the same point inside the tap window', () => {
    const { handlers, overlay, openFreeSlot } = setup();

    const touch = fakeTouch(1, 300, 400);
    handlers.onTouchStart(touchEvent(overlay, overlay, [touch], [touch]), 0);
    const endEvent = touchEvent(overlay, overlay, [], [fakeTouch(1, 300, 400)]);
    handlers.onTouchEnd(endEvent, 0);

    expect(openFreeSlot).toHaveBeenCalledWith({ pageIndex: 0, x: 30, y: 40 });
    expect(endEvent.preventDefault).toHaveBeenCalled();
  });

  it('never decides again on the click after a native touch tap, even when the page has moved under it', () => {
    // iOS 26: focusing a slot hides the toolbar, the page shifts, and the synthesized
    // click lands on the overlay beside another field. It must not take the focus there.
    const { handlers, overlay, delegate } = setup({ targetsOf: () => [target('fill', 'slot:b')] });
    const tapped = appendFillInput(overlay, 'slot:a');
    const other = appendFillInput(overlay, 'slot:b');

    const touch = fakeTouch(1, 500, 500);
    handlers.onTouchStart(touchEvent(overlay, tapped, [touch], [touch]), 0);
    const endEvent = touchEvent(overlay, tapped, [], [fakeTouch(1, 500, 500)]);
    handlers.onTouchEnd(endEvent, 0);
    tapped.focus();
    const click = mouseEvent(overlay, overlay, 500, 500);
    handlers.onClickCapture(click, 0);

    expect(endEvent.preventDefault).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(tapped);
    expect(document.activeElement).not.toBe(other);
    expect(click.stopPropagation).toHaveBeenCalled();
    expect(delegate).not.toHaveBeenCalled();
  });

  // Was 'carries a touch tap's delegate decision to its click at the touch's own point':
  // a delegate decision that already resolves a point used to wait for the synthesized
  // click, like 'native' does. It no longer can (see the file-header comment and
  // onTouchEnd): it now runs at touchend itself, and the click that follows must not
  // repeat it.
  it('runs a delegate decision with a resolved point at touchend itself, not the click that follows', () => {
    const { handlers, overlay, delegate } = setup({ tool: 'mark', targetsOf: () => [target('box', 'box:1')] });

    const touch = fakeTouch(1, 500, 500);
    handlers.onTouchStart(touchEvent(overlay, overlay, [touch], [touch]), 0);
    const endEvent = touchEvent(overlay, overlay, [], [fakeTouch(1, 500, 500)]);
    handlers.onTouchEnd(endEvent, 0);

    expect(delegate).toHaveBeenCalledTimes(1);
    expect(delegate).toHaveBeenCalledWith(endEvent, 0, { pageIndex: 0, x: 50, y: 50 }, undefined);
    expect(endEvent.preventDefault).toHaveBeenCalled();
    // The window must still see this touchend: the gesture controller finishes a drag there.
    expect(endEvent.stopPropagation).not.toHaveBeenCalled();

    // The click iOS would still synthesize (were it not already suppressed above) must
    // not decide again.
    const click = mouseEvent(overlay, overlay, 50, 950);
    handlers.onClickCapture(click, 0);
    expect(delegate).toHaveBeenCalledTimes(1);
  });

  it("forwards the decision's tool to delegate: nothing armed, a tick box in reach, runs as the mark tool", () => {
    const { handlers, overlay, delegate } = setup({ tool: 'none', targetsOf: () => [target('box', 'box:1')] });

    const event = mouseEvent(overlay, overlay, 500, 500);
    handlers.onClickCapture(event, 0);

    expect(delegate).toHaveBeenCalledWith(event, 0, { pageIndex: 0, x: 50, y: 50 }, 'symbol');
  });

  // Was "carries a touch tap's delegated tool to its click": same reasoning as above, and
  // this is the exact bug (a mark sitting in a printed checkbox, or a resize handle
  // overlapping the next box): the tap's own target is inside an existing editor
  // element, whose DraggableWrapper preventDefaults touchstart to own the drag, killing
  // iOS's synthesized click. The decision must run at touchend, from the touch's own
  // point, or it never runs at all.
  it('runs a delegate decision at touchend when the touch started on an existing editor element (the mark-in-a-box bug)', () => {
    const { handlers, overlay, delegate } = setup({ tool: 'none', targetsOf: () => [target('box', 'box:1')] });
    const element = document.createElement('div');
    element.setAttribute('data-editor-element', '');
    overlay.appendChild(element);

    const touch = fakeTouch(1, 500, 500);
    handlers.onTouchStart(touchEvent(overlay, element, [touch], [touch]), 0);
    const endEvent = touchEvent(overlay, element, [], [fakeTouch(1, 500, 500)]);
    handlers.onTouchEnd(endEvent, 0);

    expect(delegate).toHaveBeenCalledTimes(1);
    expect(delegate).toHaveBeenCalledWith(endEvent, 0, { pageIndex: 0, x: 50, y: 50 }, 'symbol');
    expect(endEvent.preventDefault).toHaveBeenCalled();
    expect(endEvent.stopPropagation).not.toHaveBeenCalled();

    // No click follows in the real bug (DraggableWrapper's touchstart preventDefault
    // kills it), but even one that did must not decide again.
    const click = mouseEvent(overlay, element, 500, 500);
    handlers.onClickCapture(click, 0);
    expect(delegate).toHaveBeenCalledTimes(1);
  });

  it('does not act on a touch that moved past the tap slop: a scroll or drag is not a tap', () => {
    const { handlers, overlay, openFreeSlot, delegate } = setup();

    handlers.onTouchStart(touchEvent(overlay, overlay, [fakeTouch(1, 300, 400)], [fakeTouch(1, 300, 400)]), 0);
    const endEvent = touchEvent(overlay, overlay, [], [fakeTouch(1, 400, 400)]);
    handlers.onTouchEnd(endEvent, 0);

    expect(openFreeSlot).not.toHaveBeenCalled();
    expect(delegate).not.toHaveBeenCalled();
    expect(endEvent.preventDefault).not.toHaveBeenCalled();
  });

  // PDK-208: dragging an element ends in a click or a touchend on the page, over the box it sits in.
  describe('a drag of an element is not a tap', () => {
    const overBox = (attribute = 'data-editor-mark') => {
      const wired = setup({ tool: 'none', targetsOf: () => [target('box', 'box:1')] });
      const element = document.createElement('div');
      element.setAttribute('data-editor-element', '');
      const part = document.createElement('div');
      part.setAttribute(attribute, '');
      element.appendChild(part);
      wired.overlay.appendChild(element);
      return { ...wired, part };
    };

    it('not even when it ends where it began', () => {
      const { handlers, overlay, part, delegate } = overBox();
      handlers.onMouseDown(mouseEvent(overlay, part, 500, 500));
      handlers.onPointerMove(pointerEvent(overlay, part, 540, 500, 'mouse', 1), 0);
      const click = mouseEvent(overlay, part, 500, 500);
      handlers.onClickCapture(click, 0);
      expect(delegate).not.toHaveBeenCalled();
      expect(click.stopPropagation).not.toHaveBeenCalled();

      handlers.onMouseDown(mouseEvent(overlay, part, 500, 500));
      handlers.onClickCapture(mouseEvent(overlay, part, 500, 500), 0);
      expect(delegate).toHaveBeenCalledTimes(1); // the next plain click is a tap again
    });

    it('a finger that trembles inside its slop is still tapping, one that goes past it is dragging', () => {
      for (const [dx, taps] of [[5, 1], [12, 0]]) {
        const { handlers, overlay, part, delegate } = overBox();
        const touch = fakeTouch(1, 500, 500);
        handlers.onTouchStart(touchEvent(overlay, part, [touch], [touch]), 0);
        handlers.onTouchEnd(touchEvent(overlay, part, [], [fakeTouch(1, 500 + dx, 500)]), 0);
        expect(delegate).toHaveBeenCalledTimes(taps);
      }
    });
  });

  it('takes no action on end once a second touch has joined', () => {
    const { handlers, overlay, openFreeSlot } = setup();

    const first = fakeTouch(1, 300, 400);
    handlers.onTouchStart(touchEvent(overlay, overlay, [first], [first]), 0);
    const second = fakeTouch(2, 500, 500);
    handlers.onTouchStart(touchEvent(overlay, overlay, [first, second], [second]), 0);
    const endEvent = touchEvent(overlay, overlay, [], [fakeTouch(1, 300, 400)]);
    handlers.onTouchEnd(endEvent, 0);

    expect(openFreeSlot).not.toHaveBeenCalled();
    expect(endEvent.preventDefault).not.toHaveBeenCalled();
  });

  it('aims a touch near a target on touchstart, and clears the aim on touchend', () => {
    const { handlers, overlay, setAimedKey } = setup({
      targetsOf: () => [target('fill', 'slot:z', { left: 25, top: 35, width: 10, height: 10 })],
    });

    const touch = fakeTouch(1, 300, 400);
    handlers.onTouchStart(touchEvent(overlay, overlay, [touch], [touch]), 0);
    expect(setAimedKey).toHaveBeenCalledWith('slot:z');

    handlers.onTouchEnd(touchEvent(overlay, overlay, [], [fakeTouch(1, 300, 400)]), 0);
    expect(setAimedKey).toHaveBeenLastCalledWith(null);
  });

  it('leaves a touch on an element\'s options bar near a box completely alone', () => {
    const { handlers, overlay, delegate } = setup({ tool: 'none', targetsOf: () => [target('box', 'box:1')] });
    const element = document.createElement('div');
    element.setAttribute('data-editor-element', '');
    const bar = document.createElement('div');
    bar.setAttribute('data-editor-actions', '');
    element.appendChild(bar);
    overlay.appendChild(element);

    const touch = fakeTouch(1, 500, 500);
    handlers.onTouchStart(touchEvent(overlay, bar, [touch], [touch]), 0);
    const endEvent = touchEvent(overlay, bar, [], [fakeTouch(1, 500, 500)]);
    handlers.onTouchEnd(endEvent, 0);

    expect(delegate).not.toHaveBeenCalled();
    expect(endEvent.preventDefault).not.toHaveBeenCalled();

    const click = mouseEvent(overlay, bar, 500, 500);
    handlers.onClickCapture(click, 0);
    expect(delegate).not.toHaveBeenCalled();
    expect(click.stopPropagation).not.toHaveBeenCalled();
  });

  it('calls dismiss before delegate when a box toggle also finishes typing (touchend)', () => {
    const { handlers, overlay, delegate, dismiss } = setup({
      tool: 'none',
      targetsOf: () => [target('box', 'box:1')],
      engaged: () => true,
    });

    const touch = fakeTouch(1, 500, 500);
    handlers.onTouchStart(touchEvent(overlay, overlay, [touch], [touch]), 0);
    const endEvent = touchEvent(overlay, overlay, [], [fakeTouch(1, 500, 500)]);
    handlers.onTouchEnd(endEvent, 0);

    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(delegate).toHaveBeenCalledTimes(1);
    expect(dismiss.mock.invocationCallOrder[0]).toBeLessThan(delegate.mock.invocationCallOrder[0]);
  });

  it('aims a hovering mouse near a target, ignores a touch pointer, and clears on leave', () => {
    const { handlers, overlay, setAimedKey } = setup({ targetsOf: () => [target('fill', 'slot:z')] });

    handlers.onPointerMove(pointerEvent(overlay, overlay, 500, 500, 'mouse', 0), 0);
    expect(setAimedKey).toHaveBeenCalledWith('slot:z');

    setAimedKey.mockClear();
    handlers.onPointerMove(pointerEvent(overlay, overlay, 500, 500, 'touch', 0), 0);
    expect(setAimedKey).not.toHaveBeenCalled();

    handlers.onPointerLeave();
    expect(setAimedKey).toHaveBeenCalledWith(null);
  });
});
