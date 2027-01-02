import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { toggleWorkspaceFullscreen, useFullscreenChange } from '#editor-ui/hooks/workspaceFullscreen.ts';

/**
 * The full-screen state: real fullscreen on the workspace when the browser allows it, else the pseudo full screen the
 * tool draws itself. `fullscreen` is either one; `toggleFullscreen` enters or leaves whichever applies. The way in and out is
 * a plain CSS fade (READ-29 retired the cord's choreography).
 */
export function useFullscreenMode(workspaceRef: { current: HTMLElement | null }) {
  const [mode, setMode] = useState({ real: false, pseudo: false });
  useFullscreenChange(workspaceRef, (real) => setMode((s) => ({ ...s, real })));
  const setPseudo = (pseudo: boolean) => setMode((s) => ({ ...s, pseudo }));
  const fullscreen = mode.real || mode.pseudo;
  const pressed = useFocusBack(workspaceRef, fullscreen);
  // Read in render: once full screen has been on, the tile row's return fades in; the tool's first showing does not.
  const seen = useRef(false);
  if (fullscreen) seen.current = true;
  return {
    fullscreen,
    pseudoFullscreen: mode.pseudo,
    fullscreenSeen: seen.current,
    toggleFullscreen: () => { pressed.current = true; toggleWorkspaceFullscreen(workspaceRef.current, mode.pseudo, setPseudo); },
  };
}

/**
 * Leaving full screen unmounts the capsule, so focus falls to the page; a keyboard reader gets the Full screen button
 * back.
 * Only a keyboard reader: moved by script after a click or tap, it would light the button's focus ring for someone who
 * never pressed Tab. A way out nobody pressed in the page (Esc out of real fullscreen, which the browser keeps to
 * itself, so no keydown arrives) counts as the keyboard's. A layout effect, so the tile row's wrapper has un-hidden by
 * then. Returns the flag full screen's own toggle sets.
 */
function useFocusBack(workspaceRef: { current: HTMLElement | null }, fullscreen: boolean) {
  const byKeyboard = useRef(true);
  const pressed = useRef(false);
  const was = useRef(fullscreen);
  useEffect(() => {
    const pointer = () => { byKeyboard.current = false; };
    const key = () => { byKeyboard.current = true; };
    window.addEventListener('pointerdown', pointer, true);
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', pointer, true); window.removeEventListener('keydown', key, true); };
  }, []);
  useLayoutEffect(() => {
    const left = was.current && !fullscreen;
    was.current = fullscreen;
    const viaToggle = pressed.current;
    pressed.current = false;
    if (!left || (viaToggle && !byKeyboard.current)) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const root = workspaceRef.current?.parentElement;
    root?.querySelector<HTMLElement>('[data-fullscreen-button]')?.focus({ preventScroll: true });
  }, [workspaceRef, fullscreen]);
  return pressed;
}
