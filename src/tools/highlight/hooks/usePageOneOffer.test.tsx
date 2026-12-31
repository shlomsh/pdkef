import 'fake-indexeddb/auto';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import '#lib/handoff/pageAvailability.ts';
import { englishHighlightMessages as t } from '../messages.ts';

// The real hash runs; the spy says when it has answered.
vi.mock('#lib/drafts/draftSourceId.ts', { spy: true });
import { sourceIdForBytes } from '#lib/drafts/draftSourceId.ts';
import { usePageOneOffer } from './usePageOneOffer.tsx';

const buffer = new Uint8Array(1000).fill(7).buffer;
const file = new File([buffer], 'book.pdf');
let container: HTMLElement;

function Probe({ savedWork = false }: { savedWork?: boolean }) {
  const { offer } = usePageOneOffer({
    pdfDocument: null, file, bytes: () => buffer, pages: 60, opening: true, savedWork, edited: false, hasMarks: savedWork, setAnnouncement: () => {}, t,
  });
  return <>{offer}</>;
}

beforeEach(() => {
  // The browser killed the tab with this book open last time, so 60 pages count as heavy.
  sessionStorage.setItem('pdf-toolkit:highlight-working:v1', 'open:1000:60');
  localStorage.clear();
  vi.mocked(sourceIdForBytes).mockClear();
  container = document.createElement('div');
  document.body.append(container);
});
afterEach(() => { act(() => render(null, container)); container.remove(); sessionStorage.clear(); });

describe('usePageOneOffer', () => {
  it('offers to split a long book after the browser killed the tab with it open', async () => {
    act(() => render(<Probe />, container));
    await waitUntil(() => container.querySelector('[data-heavy-offer]') !== null);
  });

  it('offers nothing over marks the person made before: the other tool would get the book without them', async () => {
    act(() => render(<Probe savedWork />, container));
    await waitUntil(() => vi.mocked(sourceIdForBytes).mock.settledResults[0]?.type === 'fulfilled');
    await act(async () => { await drainPromises(); });
    expect(container.querySelector('[data-heavy-offer]')).toBeNull();
  });
});
