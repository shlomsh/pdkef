// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_STEPS, STEP_CODES, stepTimeDigit, type StepCode } from './errorReportSchema.ts';
import { recentSteps, recordStep, resetStepsForTest, watchPageSignals } from './stepDiary.ts';

beforeEach(() => resetStepsForTest());

describe('stepTimeDigit', () => {
  it.each([
    [0, '0'], [999, '0'], [1000, '1'], [1999, '1'], [2000, '2'], [4999, '2'], [5000, '3'], [9999, '3'],
    [10_000, '4'], [29_999, '4'], [30_000, '5'], [59_999, '5'], [60_000, '6'], [299_999, '6'], [300_000, '7'], [9e9, '7'],
  ])('%d ms is %s', (ms, digit) => expect(stepTimeDigit(ms)).toBe(digit));
  it('treats a bad value as 0', () => {
    expect(stepTimeDigit(Number.NaN)).toBe('0');
    expect(stepTimeDigit(-5)).toBe('0');
  });
});

describe('recordStep', () => {
  it('is empty at first', () => expect(recentSteps()).toBe(''));
  it('keeps order, oldest first, as code.digit tokens', () => {
    recordStep('open_new', 100);
    recordStep('pdfjs_req', 1500);
    recordStep('pdfjs_ok', 6000);
    expect(recentSteps()).toBe('open_new.0 pdfjs_req.1 pdfjs_ok.3');
  });
  it('never throws, whatever the time or the code', () => {
    expect(() => recordStep('open_new', Number.NaN)).not.toThrow();
    expect(() => recordStep('open_new', Number.POSITIVE_INFINITY)).not.toThrow();
    expect(() => recordStep(undefined as never)).not.toThrow();
  });
  it('collapses a repeat of the last code, the latest time winning', () => {
    recordStep('open_stall', 100);
    recordStep('open_stall', 12_000);
    expect(recentSteps()).toBe('open_stall.4');
  });
  it('does not collapse a repeat that is not adjacent', () => {
    recordStep('tab_hidden', 0);
    recordStep('tab_shown', 0);
    recordStep('tab_hidden', 0);
    expect(recentSteps()).toBe('tab_hidden.0 tab_shown.0 tab_hidden.0');
  });
  it('keeps the newest MAX_STEPS', () => {
    const codes = STEP_CODES.slice(0, 4);
    for (let i = 0; i < 25; i++) recordStep(codes[i % 4], i);
    const tokens = recentSteps().split(' ');
    expect(tokens).toHaveLength(MAX_STEPS);
    expect(tokens[MAX_STEPS - 1]).toBe(`${codes[24 % 4]}.0`);
    expect(tokens[0]).toBe(`${codes[5 % 4]}.0`);
  });
  it('ignores an unknown code', () => {
    recordStep('nope' as StepCode, 0);
    expect(recentSteps()).toBe('');
  });
});

describe('watchPageSignals', () => {
  function setVisibility(state: 'hidden' | 'visible') {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot hide a page
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
    document.dispatchEvent(new Event('visibilitychange'));
  }

  it('records each signal once, and installing twice adds no second listener', () => {
    const sw = new EventTarget();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no service worker container
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: sw });
    watchPageSignals();
    watchPageSignals();
    setVisibility('hidden');
    setVisibility('visible');
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
    sw.dispatchEvent(new Event('controllerchange'));
    expect(recentSteps().split(' ').map((t) => t.split('.')[0])).toEqual(['tab_hidden', 'tab_shown', 'net_off', 'net_on', 'sw_new']);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: restore jsdom's own value
    delete (document as { visibilityState?: unknown }).visibilityState;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: restore jsdom's own value
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  });

  it('notes a page that is already hidden when the signals are installed', async () => {
    vi.resetModules();
    const fresh = await import('./stepDiary.ts');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot hide a page
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    fresh.resetStepsForTest();
    fresh.watchPageSignals();
    expect(fresh.recentSteps().split(' ').map((t) => t.split('.')[0])).toEqual(['tab_hidden']);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: restore jsdom's own value
    delete (document as { visibilityState?: unknown }).visibilityState;
  });
});
