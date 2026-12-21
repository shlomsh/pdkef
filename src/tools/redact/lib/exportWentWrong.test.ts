// PDK-181: a saved copy our own export made wrong is reported, with the kind of fault and bands only.
import { describe, expect, it } from 'vitest';
import type { CheckOutcome } from './check/runCheck.ts';
import type { CheckBox, SavedStructure } from './check/types.ts';
import { exportFault } from './exportWentWrong.ts';

const sound: SavedStructure = { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] };
const checked = (structure: Partial<SavedStructure> = {}, { boxes = [], unsolid = [], traces = {} }: { boxes?: CheckBox[]; unsolid?: CheckBox[]; traces?: object } = {}) => ({
  results: [{ term: { label: 'Zebrafish', source: 'covered', finder: () => [] }, findings: [{ kind: 'in-text', pageIndex: 136 }] }],
  unsolidBoxes: unsolid,
  structure: { ...sound, ...structure },
  traces: { saved: { thumbnails: [], attachments: [], pageDetails: [], ...traces } },
  context: { boxes: boxes.length ? boxes : unsolid, saved: { pages: Array.from({ length: 137 }, () => ({})) } },
}) as unknown as CheckOutcome;
const sizes = { heldBytes: 7_654_321, savedBytes: 123, picturePages: 3, detailsSurvived: 0 };
const box = (over: Partial<CheckBox> = {}): CheckBox => ({ pageIndex: 4, type: 'blackout', color: '#000000', left: 10, top: 10, width: 20, height: 10, ...over });
const no = { box_not_solid: false, hidden_page: false, more_than_picture: false, undrawn_part: false, form_part: false };

describe('exportFault (PDK-181)', () => {
  it('a repeated word alone is not our fault: nothing to report', () => {
    expect(exportFault(checked(), sizes)).toBeNull();
  });

  it.each([
    ['a box not solid', checked({}, { unsolid: [box({ pageIndex: 136 })] }), { box_not_solid: true }],
    ['a hidden page', checked({ hiddenPages: 1 }), { hidden_page: true }],
    ['a covered page with more than its picture', checked({ notOnlyPicture: [136] }), { more_than_picture: true }],
    ['an undrawn part', checked({ undrawnParts: [136] }), { undrawn_part: true }],
    ['a form part no page shows', checked({ unshownFormParts: ['DR/Font/Zebrafish'] }), { form_part: true }],
  ])('names %s', (_label, outcome, kind) => {
    const error = exportFault(outcome, sizes);
    expect(error?.name).toBe('RedactExportWentWrong');
    expect(error?.facts).toEqual({ ...no, ...kind, pages: '51_200', picture_pages: '2_10', held_bytes: 'under_10mb', saved_bytes: 'under_1mb' });
  });

  const white = box({ type: 'whiteout', color: '#ffffff', left: 20 });
  it.each([
    ['a white box', white],
    ['a black box in another colour', box({ color: '#cc0000', left: 20 })],
    ['a white brush stroke', box({ type: 'blur', color: undefined, strokeColor: '#ffffff', left: 20 })],
  ])('a box the person drew over with %s is their drawing, not our fault', (_label, over) => {
    const under = box();
    expect(exportFault(checked({}, { boxes: [under, over], unsolid: [under] }), sizes)).toBeNull();
  });

  it.each([
    ['alone', []],
    ['beside a mark it does not touch', [box({ type: 'whiteout', color: '#ffffff', left: 60 })]],
    ['under one of the same colour', [box({ left: 20 })]],
    ['under a blur, which is never painted over a solid box', [box({ type: 'blur', color: undefined, left: 20 })]],
    ['with an overlap elsewhere on its page', [box({ top: 60 }), box({ ...white, top: 60 })]],
    ['with an overlap on another page only', [box({ pageIndex: 5 }), box({ ...white, pageIndex: 5 })]],
  ])('a box not solid %s is still our fault', (_label, others) => {
    const bad = box();
    expect(exportFault(checked({}, { boxes: [bad, ...others], unsolid: [bad] }), sizes)?.facts).toMatchObject({ box_not_solid: true });
  });

  it('nor does a mark drawn before it, which it covers, excuse a box', () => {
    const bad = box();
    expect(exportFault(checked({}, { boxes: [white, bad], unsolid: [bad] }), sizes)?.facts).toMatchObject({ box_not_solid: true });
  });

  it.each([
    ['a thumbnail', { thumbnails: [4] }],
    ['an attachment', { attachments: [{ name: 'a', pageIndex: 4 }] }],
    ['app data', { pageDetails: [4] }],
  ])('%s left on a covered page has its own report, so it is not reported again as page structure', (_label, traces) => {
    const survived = { ...sizes, detailsSurvived: 1 };
    expect(exportFault(checked({ notOnlyPicture: [4] }, { traces }), survived)).toBeNull();
    expect(exportFault(checked({ notOnlyPicture: [4, 7] }, { traces }), survived)?.facts).toMatchObject({ more_than_picture: true });
    // Nothing else reported it, so this report does.
    expect(exportFault(checked({ notOnlyPicture: [4] }, { traces }), sizes)?.facts).toMatchObject({ more_than_picture: true });
  });

  it('a detail that survived elsewhere, like the title, does not excuse a covered page', () => {
    expect(exportFault(checked({ notOnlyPicture: [4] }, { traces: { title: 'x', thumbnails: [9] } }), { ...sizes, detailsSurvived: 1 })?.facts).toMatchObject({ more_than_picture: true });
  });

  it('carries no word, name from the file, page number or exact figure', () => {
    const error = exportFault(checked({ hiddenPages: 41, notOnlyPicture: [136], unshownFormParts: ['DR/Font/Zebrafish'] }, { unsolid: [box({ pageIndex: 136 })] }), sizes)!;
    const text = JSON.stringify([error.message, error.facts]);
    for (const secret of ['Zebrafish', 'DR/', '136', '137', '41', '7654321', '123']) expect(text).not.toContain(secret);
  });
});
