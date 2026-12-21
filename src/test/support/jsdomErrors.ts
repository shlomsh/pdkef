// PDK-173: keep jsdom's intentionally unimplemented browser APIs from drowning out a real test diagnostic.
// These are the two known, benign messages existing tests cause: component code may try canvas rendering,
// which jsdom cannot rasterise, and a link may get an ordinary click. Every other jsdom error still reaches
// jsdom's own listeners unchanged, so this cannot become a blanket warning sink.
export const KNOWN_JSDOM_ERROR =
  /Not implemented: (HTMLCanvasElement(?:'s (?:getContext\(\)|toDataURL\(\)) method: without installing the canvas npm package)|navigation to another Document)/;

type JsdomError = Error & { type?: string };
type JsdomErrorListener = (error: JsdomError) => void;
export interface VirtualConsoleLike {
  listeners(event: 'jsdomError'): JsdomErrorListener[];
  removeAllListeners(event: 'jsdomError'): unknown;
  on(event: 'jsdomError', listener: JsdomErrorListener): unknown;
  emit(event: 'jsdomError', error: JsdomError): unknown;
}

// Vitest's jsdom environment exposes its JSDOM instance as the `jsdom` global, and `virtualConsole` is that
// instance's public getter. The filter used to read jsdom's private `window._virtualConsole`, which jsdom 31
// no longer has, and did nothing for as long as that went unnoticed. Throws rather than skip.
export function jsdomVirtualConsole(scope: object): VirtualConsoleLike {
  const virtualConsole = (scope as { jsdom?: { virtualConsole?: VirtualConsoleLike } }).jsdom?.virtualConsole;
  if (!virtualConsole) throw new Error('no jsdom.virtualConsole on the test global: find where Vitest or jsdom moved it and update src/test/support/jsdomErrors.ts');
  return virtualConsole;
}

/** Drops the known jsdom errors and hands every other one to the listeners that were there before. */
export function filterKnownJsdomErrors(virtualConsole: VirtualConsoleLike): void {
  const forward = virtualConsole.listeners('jsdomError');
  virtualConsole.removeAllListeners('jsdomError');
  virtualConsole.on('jsdomError', function knownJsdomErrorFilter(error) {
    if (KNOWN_JSDOM_ERROR.test(error?.message ?? '')) return;
    for (const listener of forward) listener(error);
  });
}
