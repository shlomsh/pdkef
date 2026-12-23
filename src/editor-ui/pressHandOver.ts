// PDK-183: gives a finger's press on a selected element's halo, or on a dot that
// stands clear of a Redact box, to the neighbour it is really on. The rule is `neighbourUnderPress`; this file asks
// the browser what is under the finger, once, at press time, and re-sends the
// press to it, so the neighbour's own handlers decide what a press there means.
import { getPointerCoords } from '#editor/gestures/pointer.ts';
import { neighbourUnderPress } from '#editor/gestures/pressOwner.ts';
import type { EditorPointerEvent } from './nodeResizeTypes.ts';

const ELEMENT = '[data-editor-element], [data-redact-box-id]';
/** How long after a tap, and how near it, a mousedown is the browser's echo of that tap. */
const TAP_ECHO_MS = 700;
const TAP_ECHO_PX = 10;

/** The last tap handed over. One finger, one page, so one is enough. */
let lastTap: { target: Element; x: number; y: number; at: number } | null = null;

function neighbourTarget(own: HTMLElement, point: { x: number; y: number }): Element | null {
  // jsdom has no hit test.
  const stack = document.elementsFromPoint?.(point.x, point.y) ?? [];
  // Only a wrapper that was hit itself: a line's covers the page and takes no presses.
  const neighbours = stack
    .filter((node) => node !== own && node.matches(ELEMENT))
    .map((node) => ({ node, rect: node.getBoundingClientRect() }));
  if (neighbours.length === 0) return null;
  const handles = Array.from(own.querySelectorAll('[data-editor-resizer]'), (node) => node.getBoundingClientRect());
  // Redact sets a small box's dots clear of it, where the next line's box is.
  const clearHandlesYield = own.matches('[data-redact-box-id]');
  const owner = neighbourUnderPress({ point, own: own.getBoundingClientRect(), handles, neighbours, clearHandlesYield })?.node;
  // The deepest node there, as the browser would target: a fill input, not its wrapper.
  return owner ? stack.find((node) => owner.contains(node)) ?? owner : null;
}

function copyOf(event: EditorPointerEvent): Event {
  const shared = { bubbles: true, cancelable: event.cancelable, composed: true };
  if ('touches' in event && event.touches) {
    // A plain Event with the lists on it: not every WebKit lets a script construct a TouchEvent.
    const { touches, targetTouches, changedTouches } = event;
    return Object.assign(new Event(event.type, shared), { touches, targetTouches, changedTouches });
  }
  const { clientX, clientY, button, buttons, detail } = event as MouseEvent;
  return new MouseEvent(event.type, { ...shared, clientX, clientY, button, buttons, detail });
}

/** Sends a copy of `event` to `target` in its place. False when a handler there prevented it. */
function resend(event: EditorPointerEvent, target: Element): boolean {
  const copy = copyOf(event);
  event.stopPropagation();
  const allowed = target.dispatchEvent(copy);
  if (!allowed && event.cancelable) event.preventDefault();
  return allowed;
}

/**
 * The rest of the touch follows its start. Selecting the neighbour unmounts the
 * handle under the finger, and a touch keeps firing on its first node, where
 * nothing above it would hear it any more.
 */
function resendRestOfTouch(pressed: EventTarget, target: Element, start: { x: number; y: number }) {
  const onMove = (event: Event) => { resend(event as TouchEvent, target); };
  const onEnd = (event: Event) => {
    pressed.removeEventListener('touchmove', onMove);
    pressed.removeEventListener('touchend', onEnd);
    pressed.removeEventListener('touchcancel', onEnd);
    const allowed = resend(event as TouchEvent, target);
    if (allowed && event.type === 'touchend') lastTap = { target, ...start, at: Date.now() };
  };
  pressed.addEventListener('touchmove', onMove, { passive: false });
  pressed.addEventListener('touchend', onEnd, { passive: false });
  pressed.addEventListener('touchcancel', onEnd);
}

/**
 * True when the press was a neighbour's and has been given to it: the caller
 * does nothing more. A mouse press is never handed over, apart from the
 * mousedown the browser makes out of a tap that was.
 */
export function handOverPress(event: EditorPointerEvent, own: HTMLElement | null): boolean {
  const point = getPointerCoords(event);

  if ('touches' in event && event.touches) {
    lastTap = null;
    if (!own || event.touches.length > 1 || !event.target) return false;
    const target = neighbourTarget(own, point);
    if (!target) return false;
    resendRestOfTouch(event.target, target, point);
    resend(event, target);
    return true;
  }

  const tap = lastTap;
  lastTap = null;
  if (!tap || !tap.target.isConnected || Date.now() - tap.at > TAP_ECHO_MS) return false;
  if (Math.hypot(point.x - tap.x, point.y - tap.y) > TAP_ECHO_PX) return false;
  // A copy moves no focus, and the real one would focus the element that lost the press.
  if (resend(event, tap.target)) tap.target.closest<HTMLElement>('input, textarea, [tabindex]')?.focus({ preventScroll: true });
  event.preventDefault();
  return true;
}

/** The element a node of its own chrome belongs to. */
export const elementOf = (node: Element) => node.closest<HTMLElement>(ELEMENT);
