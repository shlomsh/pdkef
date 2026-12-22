import { render } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { useObjectUrls, useRevokeOnUnmount } from './useObjectUrls.js';

// No @testing-library/preact-hooks in this repo, so a tiny harness component
// exposes the hook's return value onto a ref every render - the same pattern
// used for real component tests elsewhere, just for a hook instead of markup.
function Harness({ apiRef }) {
  apiRef.current = useObjectUrls();
  return null;
}

describe('useObjectUrls', () => {
  let container;
  let apiRef;
  let createSpy;
  let revokeSpy;

  beforeEach(() => {
    createSpy = vi.spyOn(URL, 'createObjectURL');
    revokeSpy = vi.spyOn(URL, 'revokeObjectURL');
    container = document.createElement('div');
    document.body.appendChild(container);
    apiRef = { current: null };
    act(() => {
      render(<Harness apiRef={apiRef} />, container);
    });
  });

  afterEach(() => {
    createSpy.mockRestore();
    revokeSpy.mockRestore();
    container.remove();
  });

  it('starts with no url', () => {
    expect(apiRef.current.url).toBeNull();
  });

  it('creates an object URL from a blob', () => {
    const blob = new Blob(['a']);
    act(() => apiRef.current.setBlob(blob));
    expect(createSpy).toHaveBeenCalledWith(blob);
    expect(apiRef.current.url.startsWith('blob:')).toBe(true);
    expect(apiRef.current.url).toBe(createSpy.mock.results[0].value);
  });

  it('links a PDF as a plain download in Safari on an iPhone', () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's user agent is fixed per file, an iPhone one stands for Safari there
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', configurable: true });
    try {
      const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
      act(() => apiRef.current.setBlob(blob));
      const [linked] = createSpy.mock.calls[0];
      expect([linked.type, linked.size]).toEqual(['application/octet-stream', blob.size]);
    } finally {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: removes the iPhone user agent set above, restoring jsdom's own
      delete navigator.userAgent;
    }
  });

  it('revokes the previous url when replaced with a new blob', () => {
    act(() => apiRef.current.setBlob(new Blob(['a'])));
    const first = apiRef.current.url;
    act(() => apiRef.current.setBlob(new Blob(['b'])));
    expect(revokeSpy).toHaveBeenCalledWith(first);
    expect(apiRef.current.url.startsWith('blob:')).toBe(true);
    expect(apiRef.current.url).not.toBe(first);
  });

  it('clear() revokes the current url and resets to null', () => {
    act(() => apiRef.current.setBlob(new Blob(['a'])));
    const url = apiRef.current.url;
    act(() => apiRef.current.clear());
    expect(revokeSpy).toHaveBeenCalledWith(url);
    expect(apiRef.current.url).toBeNull();
  });

  it('clear() on an already-empty url is a no-op, not a revoke(null) call', () => {
    act(() => apiRef.current.clear());
    expect(revokeSpy).not.toHaveBeenCalled();
    expect(apiRef.current.url).toBeNull();
  });

  it('revokes whatever is current on unmount', () => {
    act(() => apiRef.current.setBlob(new Blob(['a'])));
    const url = apiRef.current.url;
    act(() => render(null, container));
    expect(revokeSpy).toHaveBeenCalledWith(url);
  });

  it('does not revoke on unmount if nothing was ever created', () => {
    act(() => render(null, container));
    expect(revokeSpy).not.toHaveBeenCalled();
  });
});

describe('useRevokeOnUnmount', () => {
  it('revokes the latest list after rerenders, not the first one', () => {
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL');
    const container = document.createElement('div');
    function H({ urls }) {
      useRevokeOnUnmount(urls);
      return null;
    }
    act(() => render(<H urls={['blob:a']} />, container));
    act(() => render(<H urls={['blob:a', 'blob:b']} />, container));
    act(() => render(null, container));
    expect(revokeSpy.mock.calls.map((c) => c[0])).toEqual(['blob:a', 'blob:b']);
    revokeSpy.mockRestore();
  });
});
