import { afterEach, expect, it } from 'vitest';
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

const settle = () => act(async () => { await drainPromises(); });
const nextClose = (dialog: HTMLDialogElement) => new Promise((resolve) => { dialog.addEventListener('close', resolve, { once: true }); });

// `requestClose()` is what the browser itself runs for Escape and for Back on Android: a cancel event, then a close
// whose own event only comes with the next frame, which jsdom does not have (PDK-215).
it('a page opened right after Escape stays open, and a close by the browser still clears the page', async () => {
  host = document.createElement('div');
  document.body.append(host);
  await act(async () => { render(<Grid />, host!); await drainPromises(); });
  const dialog = host.querySelector<HTMLDialogElement>('dialog')!;
  const title = () => dialog.querySelector('h3')!.textContent;
  expect(dialog.open).toBe(true);

  let closed = nextClose(dialog);
  dialog.requestClose();
  // Only the render itself may pass, never a frame: this press comes before the close event.
  await Promise.resolve();
  openPage(3);
  await closed;
  await settle();
  expect(dialog.open).toBe(true);
  expect(title()).toBe('Page 4 of 5');

  closed = nextClose(dialog);
  dialog.requestClose();
  await closed;
  await settle();
  expect(dialog.open).toBe(false);
  expect(title()).toBe('');

  // A close the browser never asked about.
  await act(() => openPage(1));
  expect(dialog.open).toBe(true);
  closed = nextClose(dialog);
  dialog.close();
  await closed;
  await settle();
  expect(title()).toBe('');
});
