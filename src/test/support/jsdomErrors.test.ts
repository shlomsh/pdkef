// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { filterKnownJsdomErrors, jsdomVirtualConsole, type VirtualConsoleLike } from './jsdomErrors.ts';

const notImplemented = (message: string) => Object.assign(new Error(`Not implemented: ${message}`), { type: 'not-implemented' });

// A fresh virtual console of jsdom's own class, with one listener that records what reaches it.
function recordedConsole() {
  const VirtualConsole = jsdomVirtualConsole(globalThis).constructor as new () => VirtualConsoleLike;
  const virtualConsole = new VirtualConsole();
  const reached: string[] = [];
  virtualConsole.on('jsdomError', (error) => reached.push(error.message));
  filterKnownJsdomErrors(virtualConsole);
  return { virtualConsole, reached };
}

describe('filterKnownJsdomErrors', () => {
  it('drops the two known errors', () => {
    const { virtualConsole, reached } = recordedConsole();
    virtualConsole.emit('jsdomError', notImplemented('navigation to another Document'));
    virtualConsole.emit('jsdomError', notImplemented("HTMLCanvasElement's getContext() method: without installing the canvas npm package"));
    virtualConsole.emit('jsdomError', notImplemented("HTMLCanvasElement's toDataURL() method: without installing the canvas npm package"));
    expect(reached).toEqual([]);
  });

  it('hands every other jsdom error to the listeners that were there before', () => {
    const { virtualConsole, reached } = recordedConsole();
    virtualConsole.emit('jsdomError', notImplemented('window.alert'));
    virtualConsole.emit('jsdomError', Object.assign(new Error('Could not parse CSS stylesheet'), { type: 'css-parsing' }));
    expect(reached).toEqual(['Not implemented: window.alert', 'Could not parse CSS stylesheet']);
  });
});

describe('jsdomVirtualConsole', () => {
  it('throws, naming the field, when the test global has no jsdom virtual console', () => {
    expect(() => jsdomVirtualConsole({ _virtualConsole: {} })).toThrow('jsdom.virtualConsole');
  });
});

describe('the test setup', () => {
  it('installs the filter on this window’s virtual console, in place of what was there', () => {
    expect(jsdomVirtualConsole(globalThis).listeners('jsdomError').map((listener) => listener.name)).toEqual(['knownJsdomErrorFilter']);
  });
});
