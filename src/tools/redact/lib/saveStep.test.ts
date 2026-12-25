import { describe, expect, it } from 'vitest';
import { copyOf, isSaving, NOTHING_SAVED, saveAfter, type SaveAction, type SavedExport, type SaveStep } from './saveStep.ts';

const copy: SavedExport = { blob: new Blob(['a']), name: 'redacted_a.pdf' };
const other: SavedExport = { blob: new Blob(['b']), name: 'redacted_a.pdf' };
const say = { announcement: 'x' };
const STARTED: SaveAction = { type: 'EXPORT_STARTED', ...say };
const MADE: SaveAction = { type: 'EXPORT_MADE', copy };
const HELD: SaveAction = { type: 'EXPORT_HELD', copy, action: 'download', ...say };
const DELIVERED: SaveAction = { type: 'EXPORT_DELIVERED', ...say };
const OUTDATED: SaveAction = { type: 'EXPORT_OUTDATED', ...say };
const run = (...actions: SaveAction[]) => actions.reduce<SaveStep>(saveAfter, NOTHING_SAVED);

const STEPS: Record<SaveStep['at'], SaveStep> = {
  idle: NOTHING_SAVED,
  making: run(STARTED),
  checking: run(STARTED, MADE),
  held: run(STARTED, MADE, HELD),
  saved: run(STARTED, MADE, DELIVERED),
  cancelled: run(STARTED, OUTDATED),
  failed: run(STARTED, { type: 'EXPORT_FAILED', detail: 'Could not export', ...say }),
  pictures: run(STARTED, { type: 'EXPORT_PICTURES_OFFERED', action: 'share', ...say }),
};

describe('saveAfter: where a save is, one step at a time (PDK-233)', () => {
  it('goes from nothing, through making and checking, to saved', () => {
    expect(STEPS.making).toEqual({ at: 'making' });
    expect(STEPS.checking).toEqual({ at: 'checking', copy });
    expect(STEPS.saved).toEqual({ at: 'saved', copy, anyway: null });
  });

  it('a copy the check stopped waits for the person, and is saved as one let go', () => {
    expect(STEPS.held).toEqual({ at: 'held', copy, action: 'download' });
    expect(saveAfter(STEPS.held, DELIVERED)).toEqual({ at: 'saved', copy, anyway: 'download' });
    expect(saveAfter(STEPS.held, { type: 'EXPORT_HOLD_RELEASED' })).toEqual({ at: 'idle' });
  });

  it('downloading a saved copy again changes nothing about it', () => {
    const letGo = saveAfter(STEPS.held, DELIVERED);
    expect(saveAfter(letGo, DELIVERED)).toBe(letGo);
    expect(saveAfter(STEPS.saved, DELIVERED)).toBe(STEPS.saved);
  });

  it('starts over from any step, with nothing left of the last one', () => {
    for (const step of Object.values(STEPS)) expect(saveAfter(step, STARTED)).toEqual({ at: 'making' });
  });

  it.each<[SaveStep['at'], SaveStep['at']]>([
    ['making', 'cancelled'],
    ['checking', 'cancelled'],
    ['held', 'idle'],
    ['saved', 'idle'],
  ])('%s, once the document changes, is %s', (before, after) => {
    expect(saveAfter(STEPS[before], OUTDATED)).toEqual({ at: after });
  });

  it.each<SaveStep['at']>(['idle', 'cancelled', 'failed', 'pictures'])('%s has no copy to lose, so a changed document leaves it', (at) => {
    expect(saveAfter(STEPS[at], OUTDATED)).toBe(STEPS[at]);
  });

  it('RED-50: a failure leaves no copy behind, whichever step failed, and is cleared by the next press', () => {
    for (const step of Object.values(STEPS)) expect(copyOf(saveAfter(step, { type: 'EXPORT_FAILED', detail: 'd', ...say }))).toBeNull();
    expect(STEPS.failed).toEqual({ at: 'failed', detail: 'Could not export' });
    expect(saveAfter(STEPS.failed, { type: 'EXPORT_ERROR_CLEARED' })).toEqual({ at: 'idle' });
    expect(saveAfter(STEPS.saved, { type: 'EXPORT_ERROR_CLEARED' })).toBe(STEPS.saved);
  });

  it('PDK-200: a copy whose save sheet was closed is not saved, and one saved before stays saved', () => {
    expect(saveAfter(STEPS.saved, { type: 'EXPORT_DECLINED', ...say })).toBe(STEPS.saved);
    for (const step of [STEPS.checking, STEPS.held]) expect(saveAfter(step, { type: 'EXPORT_DECLINED', ...say })).toEqual({ at: 'idle' });
  });

  it('the offer to save as pictures goes when it is declined', () => {
    expect(STEPS.pictures).toEqual({ at: 'pictures', action: 'share' });
    expect(saveAfter(STEPS.pictures, { type: 'EXPORT_PICTURES_DECLINED' })).toEqual({ at: 'idle' });
    expect(saveAfter(STEPS.held, { type: 'EXPORT_PICTURES_DECLINED' })).toBe(STEPS.held);
  });

  it('a held copy is the one the check read, also when it is passed on without what it claimed', () => {
    expect(copyOf(saveAfter(STEPS.checking, { type: 'EXPORT_HELD', copy: other, action: 'share', ...say }))).toBe(other);
  });

  it('knows when it is at work, and which copy there is', () => {
    const at = (holds: (step: SaveStep) => boolean) => Object.values(STEPS).filter(holds).map((step) => step.at);
    expect(at(isSaving)).toEqual(['making', 'checking']);
    expect(at((step) => copyOf(step) !== null)).toEqual(['checking', 'held', 'saved']);
  });
});
