// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { computerSpeed } from './computerSpeed.ts';

it('says how fast the computer is, and never fails where there is no WebGL', () => {
  const { graphics, fixed_work: work } = computerSpeed();
  expect(work).toBeGreaterThan(0);
  expect(['none', 'unknown']).toContain(graphics);
});
