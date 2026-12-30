// THROWAWAY (PDK-296 stage 1). Judges a saved page with pdf.js alone: no geometry or widths from strict.js.
import { readGlyphs } from '/src/tools/redact/lib/readGlyphs.js';
import { getPdfjs } from '/src/editor/adapters/pdf/pdfjsLoader.js';

const REAL = /[\p{L}\p{N}\p{P}\p{S}]/u;
export const glyphsOn = async (page, invisibleText) => (await readGlyphs(await getPdfjs(), page, { invisibleText })) ?? null;
/** The letter's body as a box in page points. */
export function body({ matrix: m, width }) {
  const i = Math.min(0.15, 0.3 * width); const pts = [[i, -0.15], [width - i, -0.15], [i, 0.7], [width - i, 0.7]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
const under = (g, marks, by) => { const b = body(g); return marks.some((m) => b[0] < m.x1 + by && b[2] > m.x0 - by && b[1] < m.y1 + by && b[3] > m.y0 - by); };

/** Text a person can't see on the page: every real letter must stand out from what is around it. Null when all do. */
export function hiddenText(glyphs, viewport, canvas, marks) {
  const px = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data; const W = canvas.width, H = canvas.height;
  for (const g of glyphs) {
    if (g.isSpace || !REAL.test(g.unicode) || g.width < 0.05 || under(g, marks, 0)) continue;
    const m = g.matrix; const pts = [[0, -0.25], [g.width, -0.25], [0, 0.9], [g.width, 0.9]].map(([x, y]) => viewport.convertToViewportPoint(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]));
    const x0 = Math.floor(Math.min(...pts.map((p) => p[0]))), x1 = Math.ceil(Math.max(...pts.map((p) => p[0]))), y0 = Math.floor(Math.min(...pts.map((p) => p[1]))), y1 = Math.ceil(Math.max(...pts.map((p) => p[1])));
    if (x1 <= 0 || y1 <= 0 || x0 >= W || y0 >= H) continue; // off the page: left out of the saved page
    let lo = [255, 255, 255], hi = [0, 0, 0], seen = false;
    for (let y = Math.max(0, y0); y < Math.min(H, y1) && !seen; y += 1) for (let x = Math.max(0, x0); x < Math.min(W, x1); x += 1) {
      const k = (y * W + x) * 4; for (let c = 0; c < 3; c += 1) { const v = px[k + c]; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; }
      if (hi[0] - lo[0] > 16 || hi[1] - lo[1] > 16 || hi[2] - lo[2] > 16) { seen = true; break; }
    }
    if (!seen) { window.WHY && console.log('WHY unseen', JSON.stringify([g.unicode, viewport.convertToPdfPoint(x0, y0), g.width])); return 'text nobody can see'; }
  }
  return null;
}

/** Letters with something drawn over them later: can a person still see them? The page is drawn again without its text, and
 *  each of them must make a difference. */
export async function coveredText(page, boxes, viewport, canvas) {
  if (!boxes.length) return null;
  const { OPS } = await getPdfjs(); const text = new Set([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]); const W = canvas.width, H = canvas.height;
  const bare = document.createElement('canvas'); bare.width = W; bare.height = H; const ctx = bare.getContext('2d', { willReadFrequently: true });
  await page.render({ canvas: null, canvasContext: ctx, viewport, operationsFilter: (i, l) => !text.has(l.fnArray[i]) }).promise;
  const a = canvas.getContext('2d').getImageData(0, 0, W, H).data, b = ctx.getImageData(0, 0, W, H).data; bare.width = 0;
  for (const k of boxes) {
    const p = viewport.convertToViewportPoint(k.x0, k.y0), q = viewport.convertToViewportPoint(k.x1, k.y1); let seen = false;
    for (let y = Math.max(0, Math.floor(Math.min(p[1], q[1]))); y < Math.min(H, Math.max(p[1], q[1])) && !seen; y += 1) for (let x = Math.max(0, Math.floor(Math.min(p[0], q[0]))); x < Math.min(W, Math.max(p[0], q[0])); x += 1) { const i = (y * W + x) * 4; if (Math.abs(a[i] - b[i]) > 16 || Math.abs(a[i + 1] - b[i + 1]) > 16 || Math.abs(a[i + 2] - b[i + 2]) > 16) { seen = true; break; } }
    if (!seen) { window.WHY && console.log('WHY covered', JSON.stringify(k)); return 'text covered by something drawn later'; }
  }
  return null;
}

/** Null when the saved page is safe to keep, else why not. `before` are the original page's letters. */
export async function judge(page, before, marks, patchCount) {
  const { OPS } = await getPdfjs(); const after = await glyphsOn(page, true);
  if (!before || !after) return 'page could not be read';
  // 1. letters: each one left was on the original page in that very place, none is under a mark, none is missing
  const key = (g, dx, dy) => `${g.unicode}@${Math.round(g.matrix[4]) + dx},${Math.round(g.matrix[5]) + dy}`; const at = new Map();
  for (const g of before) { const k = key(g, 0, 0); at.set(k, [...(at.get(k) ?? []), g]); }
  const [vx0, vy0, vx1, vy1] = page.view; const onPage = (g) => { const b = body(g); return b[0] < vx1 && b[2] > vx0 && b[1] < vy1 && b[3] > vy0; };
  let sure = 0;
  for (const g of after) {
    if (under(g, marks, -0.3)) return 'letter left under a mark';
    let ok; for (let dx = -1; dx <= 1 && !ok; dx += 1) for (let dy = -1; dy <= 1 && !ok; dy += 1) ok = (at.get(key(g, dx, dy)) ?? []).find((o) => Math.hypot(o.matrix[4] - g.matrix[4], o.matrix[5] - g.matrix[5]) < 0.35);
    if (!ok) return 'letter moved';
    if (under(ok, marks, -0.05)) return 'letter left under a mark'; // where it really was, before its line was moved to the grid
    if (!under(ok, marks, 0.05)) sure += 1;
  }
  if (sure !== before.filter((g) => onPage(g) && !under(g, marks, 0.05)).length) return 'letters missing';
  // 2. ink: the page without its small pictures, on a clear background, has nothing under any mark
  const S = 2; const vp = page.getViewport({ scale: S }); const list = await page.getOperatorList({ annotationMode: 0 });
  // The small pictures are tagged, and are the last thing in the page: nothing else can pass as one.
  const isTag = (l, i) => (l.fnArray[i] === OPS.beginMarkedContent || l.fnArray[i] === OPS.beginMarkedContentProps) && String(l.argsArray[i]?.[0]?.name ?? l.argsArray[i]?.[0]) === 'PdkPic';
  const tags = []; list.fnArray.forEach((_, i) => { if (isTag(list, i)) tags.push(i); });
  const tail = [OPS.paintImageXObject, OPS.save, OPS.restore, OPS.transform, OPS.dependency, OPS.beginMarkedContent, OPS.beginMarkedContentProps, OPS.endMarkedContent];
  if (tags.length !== patchCount || list.fnArray.slice(tags[0]).some((fn) => !tail.includes(fn))) return 'small pictures not found';
  const cells = marks.map((m) => { const a = vp.convertToViewportPoint(m.x0, m.y0), b = vp.convertToViewportPoint(m.x1, m.y1); return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]; });
  const X = Math.max(0, Math.floor(Math.min(...cells.map((c) => c[0])))), Y = Math.max(0, Math.floor(Math.min(...cells.map((c) => c[1])))); const X1 = Math.min(vp.width, Math.ceil(Math.max(...cells.map((c) => c[2])))), Y1 = Math.min(vp.height, Math.ceil(Math.max(...cells.map((c) => c[3]))));
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, X1 - X); canvas.height = Math.max(1, Y1 - Y); let inTag = false; const ctx = canvas.getContext('2d', { willReadFrequently: true });
  await page.render({ canvas: null, canvasContext: ctx, viewport: page.getViewport({ scale: S, offsetX: -X, offsetY: -Y }), background: 'rgba(0,0,0,0)', annotationMode: 0, operationsFilter: (i, l) => { if (isTag(l, i)) inTag = true; return !(inTag && l.fnArray[i] === OPS.paintImageXObject); } }).promise;
  for (const [x0, y0, x1, y1] of cells) {
    // the edge is left out: a neighbour's tail may reach in there, and only a sliver could hide in it
    const e = Math.min(0.2 * Math.min(y1 - y0, x1 - x0), 2.4 * S); const a = Math.max(0, Math.ceil(x0 + e - X)), b = Math.max(0, Math.ceil(y0 + e - Y)), w = Math.min(canvas.width, Math.floor(x1 - e - X)) - a, h = Math.min(canvas.height, Math.floor(y1 - e - Y)) - b;
    if (w < 1 || h < 1) continue; const d = ctx.getImageData(a, b, w, h).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 12) { const k = (i - 3) / 4; window.WHY && console.log('WHY ink', JSON.stringify({ x: k % w, y: Math.floor(k / w), w, h, e, alpha: d[i], n: d.filter((v, j) => j % 4 === 3 && v > 12).length, cell: [x0 / S, y0 / S, x1 / S, y1 / S] })); return 'something drawn under a mark'; }
  }
  canvas.width = 0; return null;
}
