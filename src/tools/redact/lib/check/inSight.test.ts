// @vitest-environment jsdom
/**
 * PDK-204: a covered or deleted word that is still in the saved file holds it only when the person cannot see it there.
 * The real check on real files, painted: what a page shows is what decides.
 */
import { describe, expect, it, vi } from 'vitest';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { boxAroundLine, buildPdf, openOriginal, type PageSpec } from '../../../../test/support/redactCheckPdfs.test-helper.ts';
import { deletedTerms } from './deletedTerms.ts';
import { runSavedFileCheck } from './runCheck.ts';
import { paintPage } from './renderBoxes.ts';
import type { CheckBox } from './types.ts';

// Spy-through: pages are really painted; one test makes one paint fail.
vi.mock('./renderBoxes.ts', { spy: true });

const cover: CheckBox = { pageIndex: 0, type: 'blackout', ...boxAroundLine(0) };
const FLAT: PageSpec = { blackouts: [cover] };

async function findings(original: PageSpec[], saved: PageSpec[], { boxes = [cover], deleted = [] as { pageIndex: number; preview: string }[] } = {}) {
  const originalBytes = await buildPdf(original);
  const { doc, close } = await openOriginal(originalBytes, PDFJS_WASM_URL);
  try {
    const out = await runSavedFileCheck({
      originalDoc: doc, originalBytes, savedBytes: await buildPdf(saved), boxes, picturePages: boxes.map((box) => box.pageIndex),
      extraTerms: deletedTerms(deleted.map((mark) => ({ ...mark, type: 'delete', kind: 'text' }))),
    });
    return out.results.flatMap((result) => result.findings);
  } finally {
    await close();
  }
}

describe('a repeat in the saved text, in sight or not (PDK-204)', () => {
  const name: PageSpec = { lines: ['Dana Levi'] };

  it('printed on another page: in plain sight', async () => {
    expect(await findings([name, name], [FLAT, name])).toEqual([{ kind: 'in-text', pageIndex: 1 }]);
  });

  it.each(['white', 'invisible'] as const)('%s text on another page: nobody sees it, so it holds', async (unseen) => {
    const hidden: PageSpec = { ...name, unseen };
    expect(await findings([name, hidden], [FLAT, hidden])).toEqual([{ kind: 'in-text', pageIndex: 1, holds: 'unseen' }]);
  });

  it('text under a drawn black box, the classic failed redaction: it holds', async () => {
    const under: PageSpec = { ...name, blackouts: [boxAroundLine(0)] };
    expect(await findings([name, under], [FLAT, under])).toEqual([{ kind: 'in-text', pageIndex: 1, holds: 'unseen' }]);
  });

  it.each([[146, 20], [148, 17], [150, 15]])('a bar just tall enough to hide the letters (from y %i, %i high) still hides them', async (y, height) => {
    const bar = { left: 4, width: 60, top: ((200 - y - height) / 200) * 100, height: (height / 200) * 100 };
    const under: PageSpec = { lines: ['HIDDEN BETA'], blackouts: [bar] };
    expect(await findings([{ lines: ['HIDDEN BETA'] }, under], [FLAT, under])).toEqual([{ kind: 'in-text', pageIndex: 1, holds: 'unseen' }]);
  });

  it('a hidden word holds however many pages another word repeats on', async () => {
    const running: PageSpec = { lines: ['Dana Levi'] };
    const hidden: PageSpec = { lines: ['Hidden Beta'], unseen: 'white' };
    const rest = [...Array.from({ length: 22 }, () => running), hidden];
    const boxes = [cover, { ...cover, ...boxAroundLine(1) }];
    const found = await findings([{ lines: ['Dana Levi', 'Hidden Beta'] }, ...rest], [{ blackouts: boxes }, ...rest], { boxes });
    expect(found.filter((finding) => finding.kind === 'in-text' && finding.holds)).toEqual([{ kind: 'in-text', pageIndex: 23, holds: 'unseen' }]);
  });

  it('a page that cannot be painted holds: nothing says the word is in sight there', async () => {
    const consoleError = vi.spyOn(console, 'error');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's canvas never runs out of memory, so the rejection is the one thing it cannot produce.
    vi.mocked(paintPage).mockRejectedValueOnce(new Error('no canvas memory'));
    expect(await findings([name, name], [{}, name])).toEqual([{ kind: 'in-text', pageIndex: 1, holds: 'unseen' }]);
    expect(consoleError).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });

  it('one copy in sight and one hidden on the same page: it holds', async () => {
    const both: PageSpec = { lines: ['Dana Levi', 'Dana Levi'], blackouts: [boxAroundLine(1)] };
    expect(await findings([name, both], [FLAT, both])).toEqual([{ kind: 'in-text', pageIndex: 1, holds: 'unseen' }]);
  });

  it('a deleted word still where it was deleted: the deletion did not come out, so it holds', async () => {
    const deleted = [{ pageIndex: 0, preview: 'Dana Levi' }];
    expect(await findings([name], [name], { boxes: [], deleted })).toEqual([{ kind: 'in-text', pageIndex: 0, holds: 'undeleted' }]);
  });

  it('a deleted word that is gone there and printed elsewhere: in plain sight', async () => {
    const deleted = [{ pageIndex: 0, preview: 'Dana Levi' }];
    expect(await findings([name, name], [{}, name], { boxes: [], deleted })).toEqual([{ kind: 'in-text', pageIndex: 1 }]);
    const twice: PageSpec = { lines: ['Dana Levi', 'Dana Levi'] };
    expect(await findings([twice], [name], { boxes: [], deleted })).toEqual([{ kind: 'in-text', pageIndex: 0 }]);
  });
});
