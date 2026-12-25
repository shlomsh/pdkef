import { render } from 'preact';
import { useState } from 'preact/hooks';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

// Warm both modules once so the per-test re-imports below only re-evaluate them.
import './IslandErrorBoundary.tsx';
import './errorReport.ts';

// The real reporter runs; the spy only watches which errors reach it.
vi.mock('./errorReport.ts', { spy: true });
let reportUncaught: MockInstance;

function Boom({ error }: { error: unknown }): null {
  throw error;
}

let container: HTMLElement | null = null;
beforeEach(() => {
  vi.resetModules();
  container = document.createElement('div');
  document.body.appendChild(container);
});
afterEach(() => {
  render(null, container!);
  container!.remove();
  vi.restoreAllMocks();
});

// Each test gets fresh modules, so the boundary and the spied reporter it calls come from one import.
async function load() {
  const mod = await import('./IslandErrorBoundary.tsx');
  reportUncaught = vi.mocked((await import('./errorReport.ts')).reportUncaught);
  return mod;
}

describe('IslandErrorBoundary', () => {
  it('reports a render error once and lets it propagate', async () => {
    const Boundary = (await load()).default;
    const error = new Error('render failed');
    expect(() => render(<Boundary><Boom error={error} /></Boundary>, container!)).toThrow(error);
    expect(reportUncaught).toHaveBeenCalledTimes(1);
    expect(reportUncaught.mock.calls[0][0]).toBe(error);
  });

  it('installs the window handlers once however many boundaries mount', async () => {
    const Boundary = (await load()).default;
    const add = vi.spyOn(window, 'addEventListener');
    const second = document.createElement('div');
    document.body.appendChild(second);
    render(<Boundary><p>one</p></Boundary>, container!);
    render(<Boundary><p>two</p></Boundary>, second);
    const count = (type: string) => add.mock.calls.filter(([t]) => t === type).length;
    expect(count('error')).toBe(1);
    expect(count('unhandledrejection')).toBe(1);
    render(null, second);
    second.remove();
  });

  it('reports once when boundaries nest', async () => {
    const Boundary = (await load()).default;
    const error = new Error('render failed');
    expect(() => render(<Boundary><Boundary><Boom error={error} /></Boundary></Boundary>, container!)).toThrow(error);
    expect(reportUncaught).toHaveBeenCalledTimes(1);
  });

  it('does not report again when the same error reaches the window handler', async () => {
    const Boundary = (await load()).default;
    const error = new Error('render failed');
    expect(() => render(<Boundary><Boom error={error} /></Boundary>, container!)).toThrow(error);
    expect(reportUncaught).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new ErrorEvent('error', { error }));
    expect(reportUncaught).toHaveBeenCalledTimes(1);
  });

  it('reports once for a throwing hook in a wrapped island, even inside another boundary', async () => {
    const mod = await load();
    const Boundary = mod.default;
    const error = new Error('hook failed');
    function Island() {
      useState(() => { throw error; });
      return null;
    }
    const Wrapped = mod.withIslandBoundary(Island, 'Island');
    expect(() => render(<Boundary><Wrapped /></Boundary>, container!)).toThrow(error);
    expect(reportUncaught).toHaveBeenCalledTimes(1);
    expect(reportUncaught.mock.calls[0].slice(1)).toEqual(['island_render', { island: 'Island' }]);
  });
});
