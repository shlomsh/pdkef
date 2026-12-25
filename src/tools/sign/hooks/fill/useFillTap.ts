/**
 * Fill mode (SNG-15): the adapter between a page overlay's raw pointer and touch events
 * and `fillTapDecision`'s pure decision (docs/sign-fill-mode.md, "Taps", "Hints",
 * "Gestures", "The focus proxy"). This hook decides nothing itself: it turns an event
 * into a `FillTapInput`, asks `fillTapDecision`, and carries out whichever
 * `FillTapDecision` comes back. What a tap *should* do lives in `fillTap.ts`; this file
 * only knows how to read a DOM event and how to act on the answer.
 *
 * A touch tap decides exactly once. `onTouchStart` only sets the aimed key (the
 * droppable look) and never acts. `onTouchEnd` decides, gated by `classifyTouchTap` so a
 * scroll or drag is never read as a tap. It carries out 'focus', 'dismiss' and
 * 'freeSlot' itself and calls `preventDefault`, so iOS synthesizes no click. A
 * 'delegate' decision that already resolved a point (`decision.at !== undefined`, e.g. a
 * detected tick box's centre) is carried out there too, for the same reason: the touch
 * may have started on an existing editor element (a mark sitting in a printed box, a
 * selected mark's resize handle), and `DraggableWrapper` preventDefaults that element's
 * own `touchstart` to own the drag, which kills iOS's synthesized click - so waiting for
 * the click would mean the tap never runs. A plain 'delegate' (no point - production's
 * own tap path, which still needs the click's own coordinates) and 'native' still wait:
 * `onClickCapture` carries out that same decision without deciding again, since the focus
 * a tap causes can move the page under the finger (iOS scrolls the field into view), so
 * the click's own point is not the tap's. Only a mouse click decides in `onClickCapture`.
 *
 * A free slot's own focus is a special case (MOBI-24): iOS only raises the keyboard for a
 * focus made synchronously inside a touch handler, before the slot's own input even
 * exists to focus. So `act` focuses the hidden proxy input first, synchronously, and only
 * then calls `openFreeSlot` - see docs/sign-fill-mode.md, "The focus proxy".
 */
import { useRef } from 'preact/hooks';
import { clientPointToPagePercent, type PageGeometry } from '#editor/geometry/coords.ts';
import { fillTapDecision } from '../../lib/fill/fillTap.ts';
import { reachTarget } from '../../lib/fill/fillReach.ts';
import { fillKeyOf, focusFillInput } from '../../lib/fill/fillDom.ts';
import { MOUSE_WOBBLE_PX, movedPress, pressWasDrag, type ElementPress } from '../../lib/fill/elementPress.ts';
import { TAP_HOLD_LIMIT_MS, TAP_MOVEMENT_TOLERANCE_PX } from '#editor-ui/hooks/useDraggableElement.js';
import { classifyTouchTap, readTapSample, type TapGestureSample } from '#lib/gestures/tapOutsideDeselect.ts';
import { useFill } from '../../components/fill/FillContext.tsx';
import { FILL_KEY_ATTR, type FillTapDecision, type FillTool, type PagePoint, type ReachTarget } from '../../lib/fill/fillTypes.ts';

type OnOverlay = { currentTarget: HTMLElement };

/** How long after a touch tap its synthesized click still belongs to it. */
const TOUCH_CLICK_WINDOW_MS = 1000;
export type FillMouseEvent = MouseEvent & OnOverlay;
export type FillPointerEvent = PointerEvent & OnOverlay;
export type FillTouchEvent = TouchEvent & OnOverlay;

export interface UseFillTapOptions {
  tool: FillTool;
  /** One page's reach targets for the armed tool. */
  targetsOf: (pageIndex: number) => ReachTarget[];
  pageGeometryOf: (pageIndex: number) => PageGeometry | undefined;
  /** A fill input has focus: text is being typed. Read at press time. */
  engaged: () => boolean;
  /** An element is selected. Read at press time. */
  selected?: () => boolean;
  /**
   * Production's own tap path (handlePageClick), at `at` when given. `tool` is set when
   * the decision ran as if a different tool were armed (nothing armed, a tap on a
   * detected tick box: 'symbol').
   */
  delegate: (event: FillMouseEvent | FillTouchEvent, pageIndex: number, at?: PagePoint, tool?: 'symbol') => void;
  /** A click on a tick box's keyboard stop (tickBoxes.ts): true when it was one, and is done. */
  tickBoxToggle?: (event: FillMouseEvent) => boolean;
  /** Finish typing and deselect (PdfWorkspace's deactivateAll). */
  dismiss: () => void;
}

export interface FillTapHandlers {
  onClickCapture: (event: FillMouseEvent, pageIndex: number) => void;
  onMouseDown: (event?: FillMouseEvent) => void;
  onPointerMove: (event: FillPointerEvent, pageIndex: number) => void;
  onPointerLeave: () => void;
  onTouchStart: (event: FillTouchEvent, pageIndex: number) => void;
  onTouchEnd: (event: FillTouchEvent, pageIndex: number) => void;
  onTouchCancel: () => void;
}

// A tap inside an existing element's own DOM (its body, its handles, its toolbar)
// belongs to production, never to fill mode - unless that DOM is itself a fill input
// (a placed text element's textarea), which must still fall through to the reach check.
const ownedByElement = (target: Element | null): boolean =>
  target?.closest('[data-editor-element]') != null && fillKeyOf(target) === null;

// With nothing armed only text already placed and the slot being typed in are typed into by a tap.
// Another empty slot takes taps while typing only so iOS's keyboard arrows reach it (PDK-252,
// fill.module.css .taps-skip-slots): to a tap it is the page.
const passedOverSlot = (target: Element | null, tool: FillTool): boolean =>
  tool === 'none' && fillKeyOf(target) !== null && target !== document.activeElement && target?.closest('[data-editor-element]') == null;

// A mouse focuses on press, before its click can decide.
const keepFocusOffPassedOverSlot = (event: FillMouseEvent | undefined, tool: FillTool): void => {
  if (event && passedOverSlot(event.target as Element | null, tool)) event.preventDefault();
};

// The fill key of the tapped element's own textarea, when the element the tap landed on
// (its hit overhang included, not only its rendered box) is a text element with a fill
// input of its own. Null for a non-text element, or one production renders without one.
const elementFillKeyOf = (target: Element | null): string | null =>
  target
    ?.closest('[data-editor-element]')
    ?.querySelector(`[${FILL_KEY_ATTR}]`)
    ?.getAttribute(FILL_KEY_ATTR) ?? null;

// The element's own options bar (Delete, colour, font) always wins over the box-first
// rule below it in fillTapDecision - see FillTapInput.onElementBar's own comment.
const onElementBar = (target: Element | null): boolean => target?.closest('[data-editor-actions]') != null;

// A mouse on a handle is resizing from the first pixel: nobody unticks a box by its handle.
const mouseSlopOn = (target: EventTarget | null): number =>
  target instanceof Element && target.closest('[data-editor-resizer]') ? 0 : MOUSE_WOBBLE_PX;

const sample = (touch: Touch): TapGestureSample =>
  readTapSample(touch, Date.now(), document.scrollingElement?.scrollTop ?? 0);

export default function useFillTap(options: UseFillTapOptions): FillTapHandlers {
  const { tool, targetsOf, pageGeometryOf, engaged, selected = () => false, delegate, tickBoxToggle, dismiss } = options;
  const { setAimedKey, openFreeSlot, proxyRef } = useFill();

  // Touch-gesture tracking, read and cleared once the tracked touch ends or is
  // cancelled. engagedAtPress is set by both a mousedown and a touchstart, and stays
  // untouched by an unrelated touch's end (see onTouchEnd) since decide() below still
  // needs to read it live for the gesture actually in progress.
  const touchStartRef = useRef<TapGestureSample | null>(null);
  const touchIdRef = useRef<number | null>(null);
  const multiTouchRef = useRef(false);
  const engagedAtPress = useRef(false);
  const selectedAtPress = useRef(false);
  // The press now down, when it began on an element: moving that element is not a tap (elementPress.ts).
  const pressRef = useRef<ElementPress | null>(null);
  // A touch decides once, at touchend. A 'native' or plain 'delegate' (no resolved point)
  // decision made there waits for the click iOS synthesizes afterwards to carry it out,
  // and that click never decides again: by then the focus that tap caused may have moved
  // the page under the finger (the toolbar hides, iOS scrolls the field into view), so the
  // click's own point is no longer the tap's. Measured on iOS 26: deciding again sent the
  // focus to whatever field slid under it. A 'delegate' that already resolved a point does
  // not go through this ref at all - see onTouchEnd - because the touch may have started
  // on an existing editor element (a mark in a printed box, a resize handle overlapping
  // the next box), whose own touchstart handler (DraggableWrapper) preventDefaults to own
  // the drag, and that kills iOS's synthesized click before it can ever carry the decision
  // out.
  const touchTapRef = useRef<{ decision: FillTapDecision; time: number } | null>(null);
  // Set at touchend, for the window below, when a delegate-with-point decision already
  // ran there (see onTouchEnd). `preventDefault` on the touch is what actually stops the
  // browser from synthesizing a click in the real bug this guards; this is only the
  // belt-and-braces backstop so a click that fires anyway (a browser quirk, or a test)
  // is swallowed instead of running the decision a second time.
  const handledTouchAtRef = useRef<number | null>(null);

  /** A browser client point, on this page, in the percent model fillTap.ts decides over. */
  const pointAt = (clientX: number, clientY: number, overlay: HTMLElement, pageIndex: number): PagePoint => {
    const rect = overlay.getBoundingClientRect();
    return {
      pageIndex,
      ...clientPointToPagePercent(
        { x: clientX, y: clientY },
        { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
        pageGeometryOf(pageIndex),
      ),
    };
  };

  /** What the armed tool's own reach finds near `at`. Screen pixels: a finger's precision
   * is a physical size, so pxPerPercent must come from the overlay's own rendered rect. */
  const reachAt = (at: PagePoint, overlay: HTMLElement): ReachTarget | null => {
    const rect = overlay.getBoundingClientRect();
    const scale = window.visualViewport?.scale ?? 1;
    return reachTarget(at, targetsOf(at.pageIndex), { x: (rect.width / 100) * scale, y: (rect.height / 100) * scale });
  };

  const decide = (target: Element | null, at: PagePoint, overlay: HTMLElement): FillTapDecision =>
    fillTapDecision({
      onFillInput: fillKeyOf(target) !== null && !passedOverSlot(target, tool),
      onElementBar: onElementBar(target),
      onElement: ownedByElement(target),
      elementFillKey: elementFillKeyOf(target),
      onMark: target?.closest('[data-editor-mark]') != null,
      typing: engagedAtPress.current,
      selected: selectedAtPress.current,
      tool,
      reach: reachAt(at, overlay),
      at,
    });

  /** Carries out a decision this hook can resolve on its own. 'native' and 'delegate'
   * are the caller's job (native focus, or production's handlePageClick) and do nothing
   * here. */
  const act = (decision: FillTapDecision): boolean => {
    if (decision.type === 'focus') {
      focusFillInput(decision.key);
      return true;
    }
    if (decision.type === 'dismiss') {
      dismiss();
      return true;
    }
    if (decision.type === 'freeSlot') {
      if (selectedAtPress.current) dismiss(); // the new text is what is being worked on now
      // Proxy first, synchronously, before the slot (and its own input) exists - MOBI-24.
      proxyRef.current?.focus({ preventScroll: true });
      openFreeSlot(decision.at);
      return true;
    }
    return false;
  };

  /** Read now: on desktop, mousedown itself blurs whatever was focused before the click fires. */
  const pressDown = (target: EventTarget | null, x: number, y: number, slop: number) => {
    engagedAtPress.current = engaged();
    selectedAtPress.current = selected();
    pressRef.current = target instanceof Element && target.closest('[data-editor-element]') ? { x, y, slop, time: Date.now(), moved: 0 } : null;
  };

  /** Whether the press ending here moved an element. Asked once: the next press starts afresh. */
  const endsDrag = (x: number, y: number): boolean => {
    const press = movedPress(pressRef.current, x, y);
    pressRef.current = null;
    return pressWasDrag(press, Date.now(), TAP_HOLD_LIMIT_MS);
  };

  const onMouseDown = (event?: FillMouseEvent) => {
    pressDown(event?.target ?? null, event?.clientX ?? 0, event?.clientY ?? 0, mouseSlopOn(event?.target ?? null));
    keepFocusOffPassedOverSlot(event, tool);
  };

  const onClickCapture = (event: FillMouseEvent, pageIndex: number) => {
    if (tickBoxToggle?.(event)) return;
    const dragged = endsDrag(event.clientX, event.clientY);
    const handledAt = handledTouchAtRef.current;
    handledTouchAtRef.current = null;
    if (handledAt !== null && Date.now() - handledAt < TOUCH_CLICK_WINDOW_MS) {
      event.stopPropagation();
      return;
    }
    const touchTap = touchTapRef.current;
    touchTapRef.current = null;
    if (touchTap && Date.now() - touchTap.time < TOUCH_CLICK_WINDOW_MS) {
      if (touchTap.decision.type === 'delegate') delegate(event, pageIndex, touchTap.decision.at, touchTap.decision.tool);
      // 'native': the input already has focus. A click that lands on the page after the
      // shift must not reach the workspace's blank-area deselect and take it away.
      else event.stopPropagation();
      return;
    }
    // A drag that ends in a click is not a tap. Left alone, not stopped: a wobbly press on one of the
    // element's own buttons is still that button's click.
    if (dragged) return;
    const at = pointAt(event.clientX, event.clientY, event.currentTarget, pageIndex);
    const decision = decide(event.target as Element | null, at, event.currentTarget);
    // Not fill mode's tap at all: leave the event completely alone so the bar's own
    // button click fires. 'native' would stopPropagation here on a click that follows a
    // touch tap (below), which would swallow this click before it ever reaches the button.
    if (decision.type === 'element') return;
    if (decision.type === 'delegate') {
      if (decision.finishTyping) dismiss();
      delegate(event, pageIndex, decision.at, decision.tool);
      return;
    }
    if (act(decision)) {
      // Stops the workspace's own blank-area deselect from also running on this click.
      event.preventDefault();
      event.stopPropagation();
    }
    // 'native': nothing else to do, the browser focuses the input on its own.
  };

  const onPointerMove = (event: FillPointerEvent, pageIndex: number) => {
    pressRef.current = movedPress(pressRef.current, event.clientX, event.clientY);
    // Pointer events, not mouse events: the mouse events iOS synthesizes after a tap
    // must never set a hover aim. A real mouse hovering has buttons === 0.
    if (event.pointerType !== 'mouse' || event.buttons !== 0) return;
    const target = event.target as Element | null;
    if (ownedByElement(target)) {
      setAimedKey(null);
      return;
    }
    const at = pointAt(event.clientX, event.clientY, event.currentTarget, pageIndex);
    setAimedKey(reachAt(at, event.currentTarget)?.key ?? null);
  };

  const onPointerLeave = () => setAimedKey(null);

  const onTouchStart = (event: FillTouchEvent, pageIndex: number) => {
    if (event.touches.length > 1) {
      multiTouchRef.current = true;
      setAimedKey(null);
      return;
    }
    const touch = event.changedTouches[0];
    touchTapRef.current = null;
    handledTouchAtRef.current = null;
    touchStartRef.current = sample(touch);
    touchIdRef.current = touch.identifier;
    multiTouchRef.current = false;
    pressDown(event.target, touch.clientX, touch.clientY, TAP_MOVEMENT_TOLERANCE_PX);
    const target = event.target as Element | null;
    if (!ownedByElement(target)) {
      const at = pointAt(touch.clientX, touch.clientY, event.currentTarget, pageIndex);
      setAimedKey(reachAt(at, event.currentTarget)?.key ?? null);
    }
    // Never preventDefault here: scrolling and pinch stay native.
  };

  const onTouchEnd = (event: FillTouchEvent, pageIndex: number) => {
    setAimedKey(null);
    const touch = Array.from(event.changedTouches).find((candidate) => candidate.identifier === touchIdRef.current);
    if (!touch) return;
    const start = touchStartRef.current;
    const multiTouch = multiTouchRef.current;
    touchStartRef.current = null;
    touchIdRef.current = null;
    multiTouchRef.current = false;
    if (endsDrag(touch.clientX, touch.clientY)) return;
    // A scroll or drag is not a tap - event.touches is empty by touchend, so the point
    // and the decision below both read clientX/Y off this changedTouches entry instead.
    if (!start || !classifyTouchTap(start, sample(touch), { multiTouch })) return;
    const target = event.target as Element | null;
    const at = pointAt(touch.clientX, touch.clientY, event.currentTarget, pageIndex);
    const decision = decide(target, at, event.currentTarget);
    // Not fill mode's tap at all: leave the touch, and the click iOS synthesizes from it,
    // completely alone so the bar's own button gets a real tap.
    if (decision.type === 'element') return;
    if (act(decision)) {
      // Suppresses the click iOS would otherwise synthesize from this touch.
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (decision.type === 'delegate' && decision.at !== undefined) {
      // Already resolved a point - production's own coordinates are not needed, so this
      // runs now rather than waiting for a click that a touchstart preventDefault
      // elsewhere on this element (DraggableWrapper) may have already killed.
      // preventDefault alone suppresses the click. No stopPropagation: the gesture
      // controller finishes an element's drag on the window's own touchend.
      if (decision.finishTyping) dismiss();
      delegate(event, pageIndex, decision.at, decision.tool);
      event.preventDefault();
      handledTouchAtRef.current = Date.now();
      return;
    }
    // 'native' and a plain 'delegate' (no point): the synthesized click carries this
    // decision out, with its own coordinates.
    touchTapRef.current = { decision, time: Date.now() };
  };

  const onTouchCancel = () => {
    touchTapRef.current = null;
    handledTouchAtRef.current = null;
    touchStartRef.current = null;
    touchIdRef.current = null;
    multiTouchRef.current = false;
    setAimedKey(null);
  };

  return { onClickCapture, onMouseDown, onPointerMove, onPointerLeave, onTouchStart, onTouchEnd, onTouchCancel };
}
