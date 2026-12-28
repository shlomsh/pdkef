// PDK-181: a saved copy our own export made wrong is reported, with the kind of fault and bands only.
import { describe, expect, it } from 'vitest';
import type { CheckOutcome } from './check/runCheck.ts';
import type { SavedStructure } from './check/types.ts';
import { exportFault } from './exportWentWrong.ts';

const sound: SavedStructure = { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] };
const checked = (structure: Partial<SavedStructure> = {}, { unsolidPages = [], traces = {} }: { unsolidPages?: number[]; traces?: object } = {}) => ({
  results: [{ term: { label: 'Zebrafish', source: 'covered', finder: () => [] }, findings: [{ kind: 'in-text', pageIndex: 136 }] }],
  unsolidPages,
  structure: { ...sound, ...structure },
  traces: { saved: { thumbnails: [], attachments: [], pageDetails: [], ...traces } },
  context: { saved: { pages: Array.from({ length: 137 }, () => ({})) } },
}) as unknown as CheckOutcome;
const sizes = { heldBytes: 7_654_321, savedBytes: 123, picturePages: 3, detailsSurvived: 0 };
const no = { box_not_solid: false, hidden_page: false, more_than_picture: false, undrawn_part: false, form_part: false };

describe('exportFault (PDK-181)', () => {
  it('a repeated word alone is not our fault: nothing to report', () => {
    expect(exportFault(checked(), sizes)).toBeNull();
  });

  it.each([
    ['a box not solid', checked({}, { unsolidPages: [136] }), { box_not_solid: true }],
    ['a hidden page', checked({ hiddenPages: 1 }), { hidden_page: true }],
    ['a covered page with more than its picture', checked({ notOnlyPicture: [136] }), { more_than_picture: true }],
    ['an undrawn part', checked({ undrawnParts: [136] }), { undrawn_part: true }],
    ['a form part no page shows', checked({ unshownFormParts: ['DR/Font/Zebrafish'] }), { form_part: true }],
  ])('names %s', (_label, outcome, kind) => {
    const error = exportFault(outcome, sizes);
    expect(error?.name).toBe('RedactExportWentWrong');
    expect(error?.facts).toEqual({ ...no, ...kind, bytes: 'under_1mb', pages: '51_200', picture_pages: '2_10', held_bytes: 'under_10mb', saved_bytes: 'under_1mb' });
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

  it('says what an undrawn part is, by kind only', () => {
    const error = exportFault(checked({ undrawnParts: [136], undrawnKinds: ['font', 'unread'] }), sizes);
    expect(error?.facts).toMatchObject({ undrawn_part: true, undrawn_font: true, undrawn_unread: true });
    expect(error?.facts).not.toHaveProperty('undrawn_image');
  });

  it('carries no word, name from the file, page number or exact figure', () => {
    const error = exportFault(checked({ hiddenPages: 41, notOnlyPicture: [136], unshownFormParts: ['DR/Font/Zebrafish'] }, { unsolidPages: [136] }), sizes)!;
    const text = JSON.stringify([error.message, error.facts]);
    for (const secret of ['Zebrafish', 'DR/', '136', '137', '41', '7654321', '123']) expect(text).not.toContain(secret);
  });
});
