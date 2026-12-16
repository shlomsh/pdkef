import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectPage } from './detect.ts';
import { ENVELOPE_ON_LAP_GRAY_B64 } from './fixtures/envelopeOnLap.ts';
import { guessCorners } from './index.ts';
import { cornerError } from './kpi.ts';
import { parsePgm } from './real/pgm.ts';
import { guessByScoredRegions } from './scoredRegions.ts';
import type { GrayImage, Quad } from '#lib/pageEnhance/quad.ts';

// A real iPhone photo (2026-10-26) of a printed flyer on a lap: its green and blue print has no
// brightness boundary with the sheet, so brightness alone ran out to the frame. The fixture is the
// 180x320 gray copy the app hands the guesser; corners read off the full photo (1125x2000).
const W = 180;
const H = 320;
const truth: Quad = [{ x: 325 / 1125, y: 590 / 2000 }, { x: 975 / 1125, y: 645 / 2000 }, { x: 910 / 1125, y: 1690 / 2000 }, { x: 108 / 1125, y: 1558 / 2000 }];
const image: GrayImage = {
  width: W,
  height: H,
  data: Uint8ClampedArray.from(atob(ENVELOPE_ON_LAP_GRAY_B64), (c) => c.charCodeAt(0)),
};
const err = (q: Quad) => Math.max(...q.map((p, i) => Math.max(Math.abs(p.x - truth[i].x), Math.abs(p.y - truth[i].y))));

describe('real photo: flyer on a lap', () => {
  it('finds the sheet by its outline', () => {
    const got = guessCorners(image);
    expect(got).not.toBeNull();
    expect(err(got!)).toBeLessThan(0.03);
  });

  it('is a case brightness alone gets wrong', () => {
    const bright = guessByScoredRegions(image);
    expect(bright === null || err(bright) > 0.08).toBe(true);
  });
});

// SCAN-70: a glossy A5 flyer printed photo up, on a dark table (Shlomi's phone check, 2026-11-14). The photo
// printed inside it has strong edges of its own, and the corners went round the photo, not the paper.
describe('real photo: a flyer found by its paper, not the photo printed on it (SCAN-70)', () => {
  const dir = new URL('./real/', import.meta.url);
  const labels = JSON.parse(readFileSync(new URL('labels.json', dir), 'utf8')) as Record<string, { corners: number[][] }>;
  it.each(['flyer-print-up-on-dark-table', 'flyer-print-up-turned'])('%s', (name) => {
    const photo = parsePgm(new Uint8Array(readFileSync(new URL(`${name}.pgm`, dir))));
    const paper = labels[name].corners.map(([x, y]) => ({ x, y })) as Quad;
    const camera = detectPage(photo).quad;
    const still = guessCorners(photo);
    expect(camera && cornerError(camera, paper)).toBeLessThan(0.035);
    expect(still && cornerError(still, paper)).toBeLessThan(0.035);
  });
});
