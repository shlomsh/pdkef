// PDK-181: a saved copy our own export made wrong is reported, with the kind of fault and bands only.
import { describe, expect, it } from 'vitest';
import type { CheckOutcome } from './check/runCheck.ts';
import type { CheckBox, SavedStructure } from './check/types.ts';
import { exportFault } from './exportWentWrong.ts';

const sound: SavedStructure = { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] };
const checked = (structure: Partial<SavedStructure> = {}, unsolidPages: number[] = [], boxes: CheckBox[] = []) => ({
  results: [{ term: { label: 'Zebrafish', source: 'covered', finder: () => [] }, findings: [{ kind: 'in-text', pageIndex: 136 }] }],
  unsolidPages,
  structure: { ...sound, ...structure },
  context: { boxes, saved: { pages: Array.from({ length: 137 }, () => ({})) } },
}) as unknown as CheckOutcome;
const sizes = { heldBytes: 7_654_321, savedBytes: 123, picturePages: 3, detailsSurvived: 0 };
const box = (over: Partial<CheckBox> = {}): CheckBox => ({ pageIndex: 4, type: 'blackout', color: '#000000', left: 10, top: 10, width: 20, height: 10, ...over });
const no = { box_not_solid: false, hidden_page: false, more_than_picture: false, undrawn_part: false, form_part: false };

describe('exportFault (PDK-181)', () => {
  it('a repeated word alone is not our fault: nothing to report', () => {
    expect(exportFault(checked(), sizes)).toBeNull();
  });

  it.each([
    ['a box not solid', checked({}, [136]), { box_not_solid: true }],
    ['a hidden page', checked({ hiddenPages: 1 }), { hidden_page: true }],
    ['a covered page with more than its picture', checked({ notOnlyPicture: [136] }), { more_than_picture: true }],
    ['an undrawn part', checked({ undrawnParts: [136] }), { undrawn_part: true }],
    ['a form part no page shows', checked({ unshownFormParts: ['DR/Font/Zebrafish'] }), { form_part: true }],
  ])('names %s', (_label, outcome, kind) => {
    const error = exportFault(outcome, sizes);
    expect(error?.name).toBe('RedactExportWentWrong');
    expect(error?.facts).toEqual({ ...no, ...kind, pages: '51_200', picture_pages: '2_10', held_bytes: 'under_10mb', saved_bytes: 'under_1mb' });
  });

  it.each([
    ['a white box', box({ type: 'whiteout', color: '#ffffff', left: 20 })],
    ['a black box in another colour', box({ color: '#cc0000', left: 20 })],
    ['a brush stroke or blur', box({ type: 'blur', color: undefined, left: 20 })],
  ])('a box the person drew over with %s is their drawing, not our fault', (_label, over) => {
    expect(exportFault(checked({}, [4], [box(), over]), sizes)).toBeNull();
  });

  it.each([
    ['alone', []],
    ['beside a mark it does not touch', [box({ type: 'whiteout', color: '#ffffff', left: 60 })]],
    ['under one of the same kind and colour', [box({ left: 20 })]],
    ['with an overlap on another page only', [box({ pageIndex: 5 }), box({ pageIndex: 5, type: 'whiteout', color: '#ffffff' })]],
  ])('a box not solid %s is still our fault', (_label, others) => {
    expect(exportFault(checked({}, [4], [box(), ...others]), sizes)?.facts).toMatchObject({ box_not_solid: true });
  });

  it('a detail left on a covered page has its own report, so it is not reported again as page structure', () => {
    expect(exportFault(checked({ notOnlyPicture: [4] }), { ...sizes, detailsSurvived: 1 })).toBeNull();
    expect(exportFault(checked({ notOnlyPicture: [4], hiddenPages: 1 }), { ...sizes, detailsSurvived: 1 })?.facts).toMatchObject({ hidden_page: true, more_than_picture: false });
  });

  it('carries no word, name from the file, page number or exact figure', () => {
    const error = exportFault(checked({ hiddenPages: 41, notOnlyPicture: [136], unshownFormParts: ['DR/Font/Zebrafish'] }, [136]), sizes)!;
    const text = JSON.stringify([error.message, error.facts]);
    for (const secret of ['Zebrafish', 'DR/', '136', '137', '41', '7654321', '123']) expect(text).not.toContain(secret);
  });
});
