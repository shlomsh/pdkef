import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { drainPromises } from '../test/support/drainPromises.ts';
import PagePreviewDialog from './PagePreviewDialog.tsx';

const messages = { close: 'Close', previous: 'Previous page', next: 'Next page', failed: 'This page could not be shown.' };
const source = { id: 1, file: new File([], 'a.pdf', { type: 'application/pdf' }), pageCount: 5 };
const drawPage = async () => 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=';

let host: HTMLElement | null = null;
let openPage: (index: number) => void = () => undefined;

/** Holds the open page as the grid does: closing clears it, a press on a page sets it. */
function Grid() {
  const [index, setIndex] = useState<number | null>(0);
  openPage = setIndex;
  const target = index === null ? null
    : { source, pageIndex: index, rotation: 0, title: `Page ${index + 1} of 5`, atStart: index === 0, atEnd: index === 4 };
  return <PagePreviewDialog target={target} drawPage={drawPage} onClose={() => setIndex(null)} onStep={() => undefined} messages={messages} />;
}

afterEach(() => {
  if (host) render(null, host);
  host?.remove();
  host = null;
});

async function showFirstPage() {
  host = document.createElement('div');
  document.body.append(host);
  await act(async () => { render(<Grid />, host!); await drainPromises(); });
  const dialog = host.querySelector<HTMLDialogElement>('dialog')!;
  expect(dialog.open).toBe(true);
  return { dialog, closed: new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true })) };
}

// `requestClose()` is what the browser itself runs for Escape and for Back on Android: a cancel event, then a close
// whose own event only comes with the next frame.
describe('PagePreviewDialog closed by the browser (PDK-215)', () => {
  it('a page opened right after Escape opens, and stays when the first close lands', async () => {
    const { dialog, closed } = await showFirstPage();
    dialog.requestClose();
    // Only the render itself may pass, never a frame: this press comes before the close event.
    await Promise.resolve();
    openPage(3);
    await closed;
    await act(async () => { await drainPromises(); });
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('h3')!.textContent).toBe('Page 4 of 5');
  });

  it('Escape alone closes it, and a close the browser never asked about clears the page too', async () => {
    const { dialog, closed } = await showFirstPage();
    dialog.requestClose();
    await closed;
    await act(async () => { await drainPromises(); });
    expect(dialog.open).toBe(false);
    expect(dialog.querySelector('h3')!.textContent).toBe('');

    await act(() => openPage(1));
    expect(dialog.open).toBe(true);
    const closedAgain = new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
    dialog.close();
    await closedAgain;
    await act(async () => { await drainPromises(); });
    expect(dialog.querySelector('h3')!.textContent).toBe('');
  });
});
