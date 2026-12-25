import { render } from 'preact';
import { act } from 'preact/test-utils';
import { expect, it } from 'vitest';
import { useAnnouncer } from './useAnnouncer.ts';

it('changes the text when the same sentence is announced again, so it is read out again', () => {
  let seen!: ReturnType<typeof useAnnouncer>;
  function Probe() { seen = useAnnouncer(); return null; }
  const container = document.createElement('div');
  act(() => render(<Probe />, container));
  act(() => seen.announce('Moved'));
  expect(seen.announcement).toBe('Moved');
  act(() => seen.announce('Moved'));
  expect(seen.announcement).toBe('Moved\u00A0');
  act(() => seen.announce('Moved'));
  expect(seen.announcement).toBe('Moved');
  render(null, container);
});
