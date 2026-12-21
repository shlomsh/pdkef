// @vitest-environment jsdom
// PDK-182: marks drawn over each other come out as drawn, so the check does not hold the file; a box the page still
// shows through is found all the same. Every case runs the real export and the real check of what it saved.
import { describe, expect, it } from 'vitest';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import '../../../../test/support/realPdfjs.ts';
import { boxAroundLine, buildPdf, openOriginal } from '../../../../test/support/redactCheckPdfs.test-helper.ts';
import { redactPdf } from '../redact.js';
import { checkBoxesFromElements } from './checkBoxes.ts';
import { runSavedFileCheck } from './runCheck.ts';

/** Exports `drawn`, then checks the saved file against `expected` (what the person drew, unless a case says otherwise). */
async function unsolidPagesAfter(drawn: Mark[], expected: Mark[] = drawn) {
  const originalBytes = await buildPdf([{ lines: ['Secret Alpha', 'Secret Beta'] }]);
  const { blob } = await redactPdf(originalBytes.slice().buffer as ArrayBuffer, drawn.map((mark, index) => ({ id: `m${index}`, ...mark })), () => {});
  const { doc, close } = await openOriginal(originalBytes, PDFJS_WASM_URL);
  try {
    const boxes = checkBoxesFromElements(expected);
    const outcome = await runSavedFileCheck({ originalDoc: doc, originalBytes, savedBytes: new Uint8Array(await blob.arrayBuffer()), boxes, extraTerms: [], picturePages: [0] });
    return outcome.unsolidPages;
  } finally {
    await close();
  }
}

type Mark = { type: string; pageIndex: number; left: number; top: number; width: number; height: number; color?: string; points?: [number, number][]; sizePt?: number };
const line = { pageIndex: 0, ...boxAroundLine(0) };
const other = { pageIndex: 0, ...boxAroundLine(1) };
const black: Mark = { type: 'blackout', color: '#000000', ...line };
const over = { ...line, left: line.left + 20, width: 60 };
const white: Mark = { type: 'whiteout', color: '#ffffff', ...over };
const red: Mark = { type: 'blackout', color: '#cc0000', ...over };
const midline = line.top + line.height / 2;
/** A diagonal white stroke across the box: its bounds hold far more than it paints. The page is 400 x 200 points. */
const stroke: Mark = {
  type: 'whiteoutStroke', color: '#ffffff', pageIndex: 0, sizePt: 12,
  points: [[10, midline - 6], [45, midline + 6]], left: 8.5, top: midline - 9, width: 38, height: 18,
};
/** One pass of a brush wide enough to cover the whole line. */
const wide: Mark = { ...stroke, sizePt: 40, points: [[3, midline], [53, midline]], left: 0, top: midline - 10, width: 58, height: 20 };
/** Passes 4 points apart with a 2 point brush: no part of the box is far from the brush's edge. */
const scribble: Mark = {
  ...stroke, sizePt: 2, left: 0, top: line.top - 0.5, width: 58.25, height: 17,
  points: Array.from({ length: 9 }, (_, i) => line.top + i * 2).flatMap((y, i): [number, number][] => (i % 2 ? [[58, y], [0, y]] : [[0, y], [58, y]])),
};

describe('overlapping marks and the check (PDK-182)', () => {
  it.each([
    ['a black box partly under a white one', [black, white]],
    ['a black box partly under a white stroke', [black, stroke]],
    ['two boxes of different colours', [black, red]],
    ['three deep', [black, red, stroke]],
    ['a black box over a white one', [white, black]],
    ['a black box under a thin white stroke', [black, { ...stroke, sizePt: 2 }]],
    ['a black box under a white stroke that covers all of it', [black, wide]],
    ['a black box under a tight thin scribble', [black, scribble]],
    ['red under blue', [red, { ...black, color: '#0000ff' }]],
    ['yellow under blue', [{ ...red, color: '#ffff00' }, { ...black, color: '#0000ff' }]],
    ['green under a red stroke', [{ ...black, color: '#00aa00' }, { ...stroke, color: '#ff0000' }]],
    ['red under a thin blue stroke', [{ ...black, color: '#ff0000' }, { ...stroke, color: '#0000ff', sizePt: 2 }]],
    ['a black box under a blur, which the export paints beneath it', [black, { type: 'blur', ...over }]],
  ] as [string, Mark[]][])('%s: nothing is wrong with the file', async (_label, marks) => {
    expect(await unsolidPagesAfter(marks)).toEqual([]);
  });

  it.each([
    ['beside an overlap on the same page', [white, red], [white, red, { ...black, ...other }]],
    ['partly under a white box', [white], [black, white]],
    ['under a white stroke that leaves most of it open', [stroke], [black, stroke]],
    ['under a white stroke that covers all of it, itself unpainted', [{ ...black, ...other }], [black, wide]],
    ['under a tight thin scribble, itself unpainted', [{ ...black, ...other }], [black, scribble]],
    ['under a blur', [{ type: 'blur', ...line }], [black, { type: 'blur', ...line }]],
  ] as [string, Mark[], Mark[]][])('a box the export never painted is found %s', async (_label, drawn, expected) => {
    expect(await unsolidPagesAfter(drawn, expected)).toEqual([0]);
  });
});
