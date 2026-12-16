// SCAN-23 on a real photo: the blank form taken once is not taken again when the light across it changes. Its hash
// moves 21-26 bits under these lights (12 is the same page); it is known by where it lies. Limit, measured: a shadow
// across a third of the page lifts its detail to 0.09, past plainDetailHeld, and it is read by its hash again.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type GrayImage, type Quad } from '#lib/pageEnhance/quad.ts';
import { parsePgm } from '../edges/real/pgm.ts';
import { INITIAL_CAPTURE_STATE, stepCapture } from './captureMachine.ts';
import { pageLook } from './hash.ts';
import type { FrameObservation } from './types.ts';

const dir = new URL('../edges/real/', import.meta.url);
const labels = JSON.parse(readFileSync(new URL('labels.json', dir), 'utf8')) as Record<string, { corners: number[][] }>;
const photo = parsePgm(new Uint8Array(readFileSync(new URL('blank-form-on-white-table.pgm', dir))));
const corners = labels['blank-form-on-white-table'].corners.map(([x, y]) => ({ x, y })) as Quad;

const lit = (img: GrayImage, f: (x: number, y: number) => number): GrayImage => {
  const data = new Uint8ClampedArray(img.data.length);
  for (let y = 0; y < img.height; y += 1) for (let x = 0; x < img.width; x += 1) data[y * img.width + x] = img.data[y * img.width + x] * f(x / img.width, y / img.height);
  return { ...img, data };
};
/** Every corner moved by up to `by` of the frame, the same way each run. */
const nudged = (by: number): Quad => corners.map((p, i) => ({ x: p.x + (i % 2 ? by : -by), y: p.y + (i < 2 ? by : -by) })) as Quad;

const frame = (t: number, image: GrayImage, quad: Quad): FrameObservation => ({
  t, quad, confidence: 0.9, sharpness: 500, area: 0.5, focus: 1000, ...pageLook(image, quad),
});
const frames = (from: number, ms: number, image: GrayImage, quad: Quad) =>
  Array.from({ length: Math.floor(ms / 33) + 1 }, (_, i) => frame(from + i * 33, image, quad));
const none = (from: number, ms: number): FrameObservation[] =>
  Array.from({ length: Math.floor(ms / 33) + 1 }, (_, i) => ({ t: from + i * 33, quad: null, confidence: 0, sharpness: 0, area: 0, hash: '0000000000000000', focus: 0 }));
const shots = (seq: FrameObservation[]) => {
  let state = INITIAL_CAPTURE_STATE;
  let fired = 0;
  for (const f of seq) {
    const step = stepCapture(state, f);
    state = step.state;
    if (step.capture) fired += 1;
  }
  return fired;
};

const LIGHTS: Record<string, (x: number, y: number) => number> = {
  'a ramp from the left': (x) => 1 - 0.15 * x,
  'a ramp from the right': (x) => 0.85 + 0.15 * x,
  'a ramp from the top': (_, y) => 1 - 0.25 * y,
  'a ramp from the bottom': (_, y) => 0.75 + 0.25 * y,
  'a shadow in one corner': (x, y) => 1 - 0.35 * Math.exp(-((x - 0.8) ** 2 + (y - 0.7) ** 2) / 0.03),
};

describe('a real blank form under a changed light (SCAN-23)', () => {
  it.each(Object.keys(LIGHTS))('%s, staying in place: taken once', (light) => {
    const later = lit(photo, LIGHTS[light]);
    expect(shots([...frames(0, 1500, photo, corners), ...frames(1533, 3000, later, nudged(0.01))])).toBe(1);
  });
  it.each(Object.keys(LIGHTS))('%s, after the lock is lost for a second: taken once', (light) => {
    const later = lit(photo, LIGHTS[light]);
    expect(shots([...frames(0, 1500, photo, corners), ...none(1533, 1200), ...frames(2766, 3000, later, nudged(0.02))])).toBe(1);
  });
});
