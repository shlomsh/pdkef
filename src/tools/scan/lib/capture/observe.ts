// One analysed camera frame for the capture machine (SCAN-08). Pure: gray pixels and a time in, the
// observation stepCapture reads out. Runs in the camera worker.
import type { GrayImage } from '#lib/pageEnhance/quad.ts';
import { detectPage } from '../edges/detect.ts';
import { pageLook } from './hash.ts';
import { borderContrast, keystone, lightFloor, runsOff } from './pageSignals.ts';
import { focusMeasure, quadArea, sharpness } from './sharpness.ts';
import type { FrameObservation } from './types.ts';

/** detectPage, then sharpness, area, hash and detail (SCAN-23) of what it found. With no page: quad null, confidence 0,
 * sharpness and area 0, and the hash of the whole frame. `focus` is focusMeasure of the centre patch, 0 without one.
 * The guidance signals (SCAN-24): `light` always, `contrast` and `keystone` with a page (contrast left out when no
 * point of the page's border has a view outside it; a page found only by its faint edges reads as zero contrast), and
 * `cutOff` (SCAN-24: paper runs on past a side to the frame's edge; false for a faint-edge page, which has no reliable paper step). */
export function observeFrame(image: GrayImage, t: number, patch: GrayImage | null): FrameObservation {
  const focus = patch ? focusMeasure(patch) : 0;
  const light = lightFloor(image);
  const { quad, confidence, lowContrast } = detectPage(image);
  if (!quad) return { t, quad: null, confidence: 0, sharpness: 0, area: 0, hash: pageLook(image, null).hash, focus, light };
  const contrast = lowContrast ? 0 : borderContrast(image, quad) ?? undefined;
  const { hash, detail } = pageLook(image, quad);
  return {
    t, quad, confidence, sharpness: sharpness(image, quad), area: quadArea(quad), hash, detail, focus,
    light, contrast, keystone: keystone(quad, image.width, image.height), cutOff: lowContrast ? false : runsOff(image, quad),
  };
}
