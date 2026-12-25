import { useEffect, useRef } from 'preact/hooks';

/**
 * A plain keyboard/pointer heuristic (not :focus-visible, which some jsdom
 * versions don't implement): a keydown anywhere sets "keyboard modality"
 * until the next pointer interaction clears it, mirroring how most
 * focus-visible polyfills work.
 */
export function useKeyboardModality() {
  const keyboardActiveRef = useRef(false);
  useEffect(() => {
    const setKeyboard = () => { keyboardActiveRef.current = true; };
    const clearKeyboard = () => { keyboardActiveRef.current = false; };
    window.addEventListener('keydown', setKeyboard, true);
    window.addEventListener('mousedown', clearKeyboard, true);
    window.addEventListener('pointerdown', clearKeyboard, true);
    return () => {
      window.removeEventListener('keydown', setKeyboard, true);
      window.removeEventListener('mousedown', clearKeyboard, true);
      window.removeEventListener('pointerdown', clearKeyboard, true);
    };
  }, []);
  return keyboardActiveRef;
}
