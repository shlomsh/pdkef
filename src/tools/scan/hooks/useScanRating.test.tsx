import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { resetRatingPromptForTests } from '#shell/RatingPrompt.tsx';
import { useScanRating } from './useScanRating.tsx';

const Host = () => useScanRating().rating;

let container: HTMLElement;
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  resetRatingPromptForTests();
  container = document.createElement('div');
  document.body.appendChild(container);
});
afterEach(() => {
  render(null, container);
  container.remove();
  vi.useRealTimers();
});

it('asks in the review window after a download', () => {
  act(() => render(<Host />, container));
  act(() => recordAction('download'));
  act(() => { vi.advanceTimersByTime(1500); });
  expect(container.querySelector('dialog')?.dataset.reviewStep).toBe('stars');
});
