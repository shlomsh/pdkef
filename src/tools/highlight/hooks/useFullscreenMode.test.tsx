import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { useFullscreenMode } from './useFullscreenMode.ts';

let container: HTMLElement | null = null;
let api: ReturnType<typeof useFullscreenMode>;
const workspaceRef: { current: HTMLElement | null } = { current: null };

function Probe() {
  api = useFullscreenMode(workspaceRef);
  return null;
}

function mount() {
  container = document.createElement('div');
  act(() => render(<Probe />, container!));
}

afterEach(() => {
  if (container) { act(() => render(null, container!)); container.remove(); container = null; }
});

describe('useFullscreenMode', () => {
  it('starts outside full screen', () => {
    mount();
    expect(api.fullscreen).toBe(false);
    expect(api.pseudoFullscreen).toBe(false);
    expect(api.fullscreenSeen).toBe(false);
  });

  it('remembers full screen has been on after it goes, so the tile row can fade back (READ-29)', () => {
    workspaceRef.current = document.createElement('div');
    mount();
    act(() => api.toggleFullscreen());
    act(() => api.toggleFullscreen());
    expect(api.fullscreen).toBe(false);
    expect(api.fullscreenSeen).toBe(true);
  });

  it('falls back to the pseudo full screen where real fullscreen is missing, and the toggle leaves it', () => {
    workspaceRef.current = document.createElement('div');
    mount();
    act(() => api.toggleFullscreen());
    expect(api.pseudoFullscreen).toBe(true);
    expect(api.fullscreen).toBe(true);
    act(() => api.toggleFullscreen());
    expect(api.fullscreen).toBe(false);
  });

  it('follows real fullscreen on the workspace, including leaving it with Esc', () => {
    const ws = document.createElement('div');
    workspaceRef.current = ws;
    mount();
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => ws });
    act(() => { document.dispatchEvent(new Event('fullscreenchange')); });
    expect(api.fullscreen).toBe(true);
    expect(api.pseudoFullscreen).toBe(false);
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => null });
    act(() => { document.dispatchEvent(new Event('fullscreenchange')); });
    expect(api.fullscreen).toBe(false);
  });
  it('after a keyboard way out, focus that fell to the page goes back to the Full screen button (READ-29)', () => {
    const root = document.createElement('div');
    const chip = document.createElement('button');
    chip.setAttribute('data-fullscreen-button', '');
    const ws = document.createElement('div');
    root.append(chip, ws);
    document.body.appendChild(root);
    workspaceRef.current = ws;
    mount();
    act(() => api.toggleFullscreen());
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    (document.activeElement as HTMLElement | null)?.blur();
    act(() => api.toggleFullscreen());
    expect(document.activeElement).toBe(chip);
    root.remove();
  });

  it('after a click or tap out, focus stays where it fell: no focus ring for someone who never pressed Tab', () => {
    const root = document.createElement('div');
    const chip = document.createElement('button');
    chip.setAttribute('data-fullscreen-button', '');
    const ws = document.createElement('div');
    root.append(chip, ws);
    document.body.appendChild(root);
    workspaceRef.current = ws;
    mount();
    act(() => api.toggleFullscreen());
    window.dispatchEvent(new PointerEvent('pointerdown'));
    act(() => api.toggleFullscreen());
    expect(document.activeElement).toBe(document.body);
    root.remove();
  });
  it('Esc out of real fullscreen returns focus to the chip even after a click: the browser keeps that Esc to itself', () => {
    const root = document.createElement('div');
    const chip = document.createElement('button');
    chip.setAttribute('data-fullscreen-button', '');
    const ws = document.createElement('div');
    root.append(chip, ws);
    document.body.appendChild(root);
    workspaceRef.current = ws;
    mount();
    window.dispatchEvent(new PointerEvent('pointerdown'));
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => ws });
    act(() => { document.dispatchEvent(new Event('fullscreenchange')); });
    (document.activeElement as HTMLElement | null)?.blur();
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => null });
    act(() => { document.dispatchEvent(new Event('fullscreenchange')); });
    expect(document.activeElement).toBe(chip);
    root.remove();
  });
});
