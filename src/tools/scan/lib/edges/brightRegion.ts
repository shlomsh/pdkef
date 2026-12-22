// Splits bright from dark: the threshold scoredRegions.ts starts from.

/** Otsu's threshold over a 256-bin histogram, or -1 when the image has a single level. */
export function otsu(values: Float32Array): number {
  const hist = new Float64Array(256);
  for (let i = 0; i < values.length; i += 1) hist[Math.min(255, Math.max(0, Math.round(values[i])))] += 1;
  const total = values.length;
  let sumAll = 0;
  for (let t = 0; t < 256; t += 1) sumAll += t * hist[t];
  let wB = 0;
  let sumB = 0;
  let best = -1;
  let bestVar = 0;
  for (let t = 0; t < 256; t += 1) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const diff = sumB / wB - (sumAll - sumB) / wF;
    const v = wB * wF * diff * diff;
    if (v > bestVar) { bestVar = v; best = t; }
  }
  return best;
}
