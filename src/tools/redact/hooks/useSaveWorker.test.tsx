import { render } from 'preact';
import { act } from 'preact/test-utils';
import { expect, it } from 'vitest';
import '../../../test/support/realPdfjs.ts';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import { withSaveWorker } from '../lib/saveWorker.ts';
import useSaveWorker from './useSaveWorker.ts';

const lib = await getPdfjs();
/** The worker a save would get now. It is kept after the save only while the hook keeps one. */
const used = () => withSaveWorker(lib, async (worker) => worker);

const Host = ({ marks }: { marks: number }) => {
  useSaveWorker({ document: { file: new File([], 'a.pdf'), pdfDocument: {} }, edits: { elements: Array(marks).fill({}) } } as never);
  return null;
};
const setHidden = (hidden: boolean) => {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no tab to put out of sight
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  document.dispatchEvent(new Event('visibilitychange'));
};

it('keeps a worker from the first mark, none while the tab is out of sight, and none once closed', async () => {
  const root = document.createElement('div');
  act(() => render(<Host marks={0} />, root));
  expect((await used()).destroyed).toBe(true);
  act(() => render(<Host marks={1} />, root));
  const idle = await used();
  expect(idle.destroyed).toBe(false);
  setHidden(true);
  expect(idle.destroyed).toBe(true);
  expect((await used()).destroyed).toBe(true);
  setHidden(false);
  const again = await used();
  expect(again.destroyed).toBe(false);
  act(() => render(null, root));
  expect(again.destroyed).toBe(true);
  setHidden(false);
  expect((await used()).destroyed).toBe(true);
});
