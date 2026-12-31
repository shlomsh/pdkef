import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import useSaveWorker from './useSaveWorker.ts';

const kept = vi.hoisted(() => ({ count: 0 }));
vi.mock('../lib/saveWorker.ts', () => ({
  keepSaveWorker: () => {
    let on = true;
    kept.count++;
    return () => { if (on) kept.count--; on = false; };
  },
}));

afterEach(() => { vi.restoreAllMocks(); });

it('keeps one worker from the first mark, none while the tab is out of sight, and none once closed', () => {
  const root = document.createElement('div');
  const state = (marks: number) => ({ document: { file: new File([], 'a.pdf'), pdfDocument: {} }, edits: { elements: Array(marks).fill({}) } }) as never;
  const Host = ({ marks }: { marks: number }) => { useSaveWorker(state(marks)); return null; };
  const show = (visible: boolean) => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(!visible);
    document.dispatchEvent(new Event('visibilitychange'));
  };
  act(() => render(<Host marks={0} />, root));
  expect(kept.count).toBe(0);
  act(() => render(<Host marks={1} />, root));
  expect(kept.count).toBe(1);
  show(false);
  expect(kept.count).toBe(0);
  show(true);
  expect(kept.count).toBe(1);
  act(() => render(null, root));
  show(true);
  expect(kept.count).toBe(0);
});
