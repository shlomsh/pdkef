import { useRef } from 'preact/hooks';
import { DOUBLE_TAP_MS } from '#editor-ui/hooks/toolArming.js';

/**
 * The toolbar's Delete with a box selected removes that box. `removeSelected` is absent when none is, and the press then goes to
 * `armTool`, as for any tool. The second click of a double-click is part of the first: it does not turn the tool on.
 */
export default function useDeletePress(removeSelected: (() => void) | undefined, armTool: (tool: string) => (event: MouseEvent) => void) {
  const removedAt = useRef(-Infinity);
  return (tool: string) => tool !== 'delete' ? armTool(tool) : (event: MouseEvent) => {
    if (removeSelected) {
      removedAt.current = event.timeStamp;
      removeSelected();
    } else if (event.timeStamp - removedAt.current >= DOUBLE_TAP_MS) armTool(tool)(event);
  };
}
