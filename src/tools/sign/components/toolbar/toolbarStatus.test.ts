import { describe, expect, it, vi } from 'vitest';
import { fieldNavOf, fieldSummaryOf, NOOP_FIELD_NAVIGATION } from './toolbarStatus.ts';
import { signFeedbackUrl } from '../../lib/signFeedbackUrl.ts';
import { englishSignMessages as t } from '../../messages';

describe('fieldSummaryOf', () => {
  const summary = (state: Parameters<typeof fieldSummaryOf>[0]['state']) => fieldSummaryOf({ state, count: 0, detail: 'boom' }, t);
  const link = { label: t.fieldsCheckDetailsLink, href: signFeedbackUrl('boom') };

  it.each(['pending', 'done'] as const)('says nothing while %s', (state) => {
    expect(summary(state)).toEqual({ problem: false, action: undefined, text: null });
  });

  it('reports a failed check with the prefilled report link', () => {
    expect(summary('failed')).toEqual({ problem: true, action: link, text: t.fieldsCheckFailed });
  });

  it('reports a check that never started with the link too', () => {
    expect(summary('not-started')).toEqual({ problem: true, action: link, text: t.fieldsCheckNotStarted });
  });

  it('reports an unavailable detector without a link', () => {
    expect(summary('unavailable')).toEqual({ problem: true, action: undefined, text: t.fieldsCheckUnavailable });
  });
});

describe('fieldNavOf', () => {
  const goToNext = vi.fn();
  const goToPrevious = vi.fn();
  const open: Parameters<typeof fieldNavOf>[0] = {
    enabled: false,
    fieldNavigation: { ...NOOP_FIELD_NAVIGATION, hasFields: true, hasNext: true, goToNext, goToPrevious },
    selectedTool: 'text',
    activeType: undefined,
    elementNavTakesOver: false,
    t,
  };

  it('offers the field arrows while filling', () => {
    expect(fieldNavOf(open)).toEqual({
      hasNext: true,
      hasPrevious: false,
      onNext: goToNext,
      onPrevious: goToPrevious,
      direction: 'ltr',
      nextLabel: t.nextFieldLabel,
      previousLabel: t.previousFieldLabel,
    });
  });

  it('counts an armed Date tool or a selected text box as filling', () => {
    expect(fieldNavOf({ ...open, selectedTool: 'date' })).not.toBeNull();
    expect(fieldNavOf({ ...open, selectedTool: null, activeType: 'text' })).not.toBeNull();
  });

  it.each([
    ['fill mode is on', { enabled: true }],
    ['the document has no fields', { fieldNavigation: NOOP_FIELD_NAVIGATION }],
    ['nobody is filling fields', { selectedTool: null }],
    ['the element grows its own arrows', { elementNavTakesOver: true }],
  ])('is off when %s', (_, change) => {
    expect(fieldNavOf({ ...open, ...change })).toBeNull();
  });
});
