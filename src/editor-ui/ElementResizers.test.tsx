// MOBI-12: on a phone every handle has a 44px halo, and a short text box's
// side handle (rendered last) covers both corner dots on its edge. The press
// is routed to the handle nearest the touch, whichever node the browser hit.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it, afterEach, vi } from 'vitest';
import type { NodeResizeStart } from './nodeResizeTypes.ts';
import ElementResizers from './ElementResizers.tsx';

// A 100x20 box at (100, 100): the side handle's 46px halo spans y 87-133 and
// hides both right-hand corner dots (centred at y 100 and y 120).
const HANDLE_CENTRES: Record<string, { x: number; y: number }> = {
  'top-left': { x: 100, y: 100 },
  'top-right': { x: 200, y: 100 },
  'bottom-left': { x: 100, y: 120 },
  'bottom-right': { x: 200, y: 120 },
  left: { x: 100, y: 110 },
  right: { x: 200, y: 110 },
};

// PDK-171: an inactive non-line element must not pay for the message table copy.
describe('ElementResizers on an inactive non-line element', () => {
  it('renders nothing and never touches messages', () => {
    let touched = 0;
    const messages = new Proxy({}, {
      ownKeys() { touched++; return []; },
      get() { touched++; return undefined; },
      getOwnPropertyDescriptor() { touched++; return undefined; },
    });
    const container = document.createElement('div');
    document.body.appendChild(container);
    act(() => {
      render(
        <ElementResizers
          element={{ id: 'b1', type: 'blackout', pageIndex: 0 } as any}
          isActive={false}
          onResizeStart={vi.fn()}
          messages={messages}
        />,
        container,
      );
    });
    expect(container.innerHTML).toBe('');
    expect(touched).toBe(0);
    act(() => render(null, container as any));
    container.remove();
  });
});

describe('ElementResizers routes a press to the nearest handle', () => {
  let container: HTMLDivElement | null;

  afterEach(() => {
    if (container) {
      act(() => render(null, container as any));
      container.remove();
      container = null;
    }
  });

  function mount() {
    const onResizeStart = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => {
      render(
        <ElementResizers
          element={{ id: 't1', type: 'text', pageIndex: 0, left: 10, top: 10, text: '18/09/2026' } as any}
          isActive
          onResizeStart={onResizeStart}
        />,
        container as any,
      );
    });
    container.querySelectorAll<HTMLElement>('[data-editor-resizer]').forEach((node) => {
      const centre = HANDLE_CENTRES[node.dataset.editorResizer as string];
      node.getBoundingClientRect = () => ({
        left: centre.x - 5, top: centre.y - 5, width: 10, height: 10,
        right: centre.x + 5, bottom: centre.y + 5, x: centre.x - 5, y: centre.y - 5, toJSON() {},
      }) as DOMRect;
    });
    return { onResizeStart };
  }

  function press(handle: string, at: { x: number; y: number }, touch = false) {
    const node = (container as HTMLDivElement).querySelector(`[data-editor-resizer="${handle}"]`) as HTMLElement;
    act(() => {
      if (touch) {
        const event = new Event('touchstart', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'touches', { value: [{ clientX: at.x, clientY: at.y }] });
        node.dispatchEvent(event);
      } else {
        node.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y }));
      }
    });
  }

  it('starts a corner resize when the side handle catches a touch at the corner', () => {
    const { onResizeStart } = mount();
    press('right', { x: 203, y: 124 }, true);
    expect(onResizeStart).toHaveBeenCalledTimes(1);
    expect(onResizeStart.mock.calls[0][1]).toBe('bottom-right');
  });

  it('keeps the span resize for a touch at mid-edge', () => {
    const { onResizeStart } = mount();
    press('right', { x: 205, y: 109 }, true);
    expect(onResizeStart.mock.calls[0][1]).toBe('right');
  });

  it('routes a mouse press the same way', () => {
    const { onResizeStart } = mount();
    press('right', { x: 199, y: 101 });
    expect(onResizeStart.mock.calls[0][1]).toBe('top-right');
  });

  it('falls back to the pressed handle when nothing has layout', () => {
    const { onResizeStart } = mount();
    (container as HTMLDivElement).querySelectorAll<HTMLElement>('[data-editor-resizer]').forEach((node) => {
      node.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON() {} }) as DOMRect;
    });
    press('right', { x: 203, y: 124 }, true);
    expect(onResizeStart.mock.calls[0][1]).toBe('right');
  });
});

// PDK-183: a selected thin box's halo reaches over a box on the next line. A
// finger inside that box means that box. jsdom has no hit test, so the stack
// under the point is worked out here from the same rects.
describe('ElementResizers gives a press inside a neighbour to the neighbour', () => {
  type Box = [left: number, top: number, width: number, height: number];
  const OWN: Box = [100, 100, 140, 8];
  const cleanups: Array<() => void> = [];
  afterEach(() => { cleanups.splice(0).forEach((undo) => undo()); });

  const lay = (node: Element, [left, top, width, height]: Box) => {
    node.getBoundingClientRect = () => new DOMRect(left, top, width, height);
  };

  function mount({ type = 'blackout', own = OWN, neighbour = null as Box | null, redact = false } = {}) {
    const page = document.createElement('div');
    document.body.appendChild(page);
    const ownNode = document.createElement('div');
    ownNode.dataset[redact ? 'redactBoxId' : 'editorElement'] = 'own';
    lay(ownNode, own);
    page.appendChild(ownNode);
    const onResizeStart = vi.fn();
    // What every real one does first (useNodeResize): the press goes no further.
    const startResize: NodeResizeStart = (event, handle) => { onResizeStart(event, handle); event.stopPropagation(); event.preventDefault(); };
    act(() => render(
      <ElementResizers element={{ id: 'own', type, pageIndex: 0, text: 'x', x1: 1, y1: 1, x2: 9, y2: 9 } as any} isActive onResizeStart={startResize} />,
      ownNode,
    ));
    const [left, top, width, height] = own;
    ownNode.querySelectorAll<HTMLElement>('[data-editor-resizer]').forEach((node) => {
      const name = node.dataset.editorResizer as string;
      const x = name.includes('left') ? left : name.includes('right') ? left + width : left + width / 2;
      const y = name.includes('top') ? top : name.includes('bottom') ? top + height : top + height / 2;
      lay(node, [x - 4, y - 4, 8, 8]);
    });
    const other = document.createElement('div');
    other.dataset.redactBoxId = 'other';
    const heard: string[] = [];
    for (const kind of ['touchstart', 'touchmove', 'touchend', 'mousedown']) {
      other.addEventListener(kind, (event) => {
        const at = (event as TouchEvent).touches?.[0] ?? (event as MouseEvent);
        heard.push(at.clientX === undefined ? kind : `${kind} ${at.clientX},${at.clientY}`);
      });
    }
    if (neighbour) { lay(other, neighbour); page.appendChild(other); }
    document.elementsFromPoint = (x, y) => [other, ownNode].filter((node) => {
      const r = node.getBoundingClientRect();
      return node.isConnected && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
    cleanups.push(() => {
      act(() => render(null, ownNode));
      page.remove();
      delete (document as any).elementsFromPoint;
    });
    return { onResizeStart, heard, other, handle: (name: string) => ownNode.querySelector(`[data-editor-resizer="${name}"]`) as HTMLElement };
  }

  const touch = (node: Element, kind: string, x: number, y: number, fingers = 1) => {
    const event = new Event(kind, { bubbles: true, cancelable: true });
    const list = Array.from({ length: fingers }, (_, identifier) => ({ identifier, clientX: x, clientY: y }));
    Object.assign(event, { touches: kind === 'touchend' ? [] : list, targetTouches: [], changedTouches: list });
    node.dispatchEvent(event);
    return event;
  };
  const mouse = (node: Element, x: number, y: number) => {
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: x, clientY: y });
    node.dispatchEvent(event);
    return event;
  };

  it.each<[string, string, number, number, Box]>([
    ['above', 'top', 170, 85, [100, 74, 140, 16]],
    ['below', 'bottom', 170, 120, [100, 118, 140, 16]],
    ['beside', 'right', 252, 104, [248, 96, 60, 16]],
  ])('%s', (_side, name, x, y, neighbour) => {
    const { onResizeStart, heard, handle } = mount({ neighbour });
    touch(handle(name), 'touchstart', x, y);
    expect(heard).toEqual([`touchstart ${x},${y}`]);
    expect(onResizeStart).not.toHaveBeenCalled();
  });

  it.each<[string, number, number, Box | null]>([
    ['no neighbour', 170, 85, null],
    ['the gap before the neighbour', 170, 93, [100, 74, 140, 16]],
    ['the selected box where the neighbour overlaps it', 130, 101, [100, 86, 140, 16]],
    ['the visible handle over the neighbour', 170, 97, [100, 84, 140, 16]],
  ])('still resizes from %s', (_where, x, y, neighbour) => {
    const { onResizeStart, heard, handle } = mount({ neighbour });
    touch(handle('top'), 'touchstart', x, y);
    expect(onResizeStart).toHaveBeenCalledTimes(1);
    expect(heard).toEqual([]);
  });

  it.each([[true, 0], [false, 1]])('on a dot that stands clear of its box, over the neighbour (Redact: %s)', (redact, resizes) => {
    const { onResizeStart, heard, handle } = mount({ redact, neighbour: [100, 118, 140, 16] });
    lay(handle('bottom'), [166, 117, 8, 8]);
    touch(handle('bottom'), 'touchstart', 170, 121);
    expect(onResizeStart).toHaveBeenCalledTimes(resizes);
    expect(heard).toHaveLength(1 - resizes);
  });

  it('leaves a mouse press alone', () => {
    const { onResizeStart, heard, handle } = mount({ neighbour: [100, 74, 140, 16] });
    mouse(handle('top'), 170, 85);
    expect(onResizeStart).toHaveBeenCalledTimes(1);
    expect(heard).toEqual([]);
  });

  it('leaves a pinch alone', () => {
    const { heard, handle } = mount({ neighbour: [100, 74, 140, 16] });
    touch(handle('top'), 'touchstart', 170, 85, 2);
    expect(heard).toEqual([]);
  });

  it('leaves a line endpoint alone, whose wrapper is the whole page', () => {
    const { onResizeStart, heard, handle } = mount({ type: 'line', own: [0, 0, 600, 800], neighbour: [100, 74, 140, 16] });
    touch(handle('line-start'), 'touchstart', 170, 85);
    expect(onResizeStart.mock.calls[0]).toEqual([expect.anything(), 'line-start']);
    expect(heard).toEqual([]);
  });

  it('works the same around a text box, and on its visible handle', () => {
    const { onResizeStart, heard, handle } = mount({ type: 'text', neighbour: [100, 74, 200, 24] });
    touch(handle('right'), 'touchstart', 238, 85);
    expect(heard).toEqual(['touchstart 238,85']);
    touch(handle('right'), 'touchstart', 241, 97);
    expect(onResizeStart).toHaveBeenCalledTimes(1);
    expect(onResizeStart.mock.calls[0][1]).toBe('top-right');
  });

  it('sends the rest of the touch too, after the handle under the finger is gone', () => {
    const { heard, other, handle } = mount({ neighbour: [100, 74, 140, 16] });
    other.addEventListener('touchstart', (event) => event.preventDefault());
    const top = handle('top');
    const windowMoves = vi.fn();
    window.addEventListener('touchmove', windowMoves);
    cleanups.push(() => window.removeEventListener('touchmove', windowMoves));
    // Prevented on the neighbour, so prevented for real: no mousedown follows.
    expect(touch(top, 'touchstart', 170, 85).defaultPrevented).toBe(true);
    top.remove();
    touch(top, 'touchmove', 175, 60);
    touch(top, 'touchend', 175, 60);
    touch(top, 'touchmove', 180, 60);
    expect(heard).toEqual(['touchstart 170,85', 'touchmove 175,60', 'touchend']);
    // The drag listens on window: one move of the finger, heard there once.
    expect(windowMoves).toHaveBeenCalledTimes(1);
  });

  it('gives the mousedown the browser makes from the tap to the same neighbour, once', () => {
    const { onResizeStart, heard, handle } = mount({ neighbour: [100, 74, 140, 16] });
    expect(touch(handle('top'), 'touchstart', 170, 85).defaultPrevented).toBe(false);
    touch(handle('top'), 'touchend', 170, 85);
    mouse(handle('top'), 170, 85);
    expect(heard).toEqual(['touchstart 170,85', 'touchend', 'mousedown 170,85']);
    expect(onResizeStart).not.toHaveBeenCalled();
    mouse(handle('top'), 170, 85);
    expect(onResizeStart).toHaveBeenCalledTimes(1);
  });
});
