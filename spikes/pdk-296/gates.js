// THROWAWAY (PDK-296 stage 1). Judges a saved page with pdf.js alone: no geometry or widths from strict.js.
import { readPageGlyphs } from '/src/tools/redact/lib/pageGlyphs.ts';
import { getPdfjs } from '/src/editor/adapters/pdf/pdfjsLoader.js';

/** Every letter the page shows, each with the number of the text operation that drew it (`op`). */
export async function glyphsOn(page, invisibleText) {
  const { OPS } = await getPdfjs(); const list = await page.getOperatorList({ annotationMode: 0 }); let n = -1;
  const args = list.argsArray.map((a, i) => { if (list.fnArray[i] !== OPS.showText) return a; n += 1; const op = n; return [(a[0] ?? []).map((x) => (x && typeof x === 'object' ? { ...x, unicode: `${op}|${x.unicode ?? ''}` } : x))]; });
  return readPageGlyphs({ fnArray: list.fnArray, argsArray: args }, OPS, (name) => { try { return page.commonObjs.get(name); } catch { return null; } }, { invisibleText })
    .map((x) => { const k = x.unicode.indexOf('|'); return { ...x, op: Number(x.unicode.slice(0, k)), unicode: x.unicode.slice(k + 1) }; });
}
/** The letter's body as a box in page points. */
export function body({ matrix: m, width }) {
  const i = Math.min(0.15, 0.3 * width); const pts = [[i, -0.15], [width - i, -0.15], [i, 0.7], [width - i, 0.7]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
const under = (g, marks, by) => { const b = body(g); return marks.some((m) => b[0] < m.x1 + by && b[2] > m.x0 - by && b[1] < m.y1 + by && b[3] > m.y0 - by); };

/**
 * Text a person can't see (under an old bar, white on white, clear, clipped away, too small). The page is drawn again
 * without its text, and every letter that will stay must make a difference in a spot no other letter reaches. Letters
 * drawn over each other are told apart by leaving out only some of them. Gives the letters that can't be seen, or a reason to
 * give up on the page.
 */
export async function hiddenText(page, glyphs, viewport, canvas, marks) {
  const { OPS } = await getPdfjs(); const W = canvas.width, H = canvas.height; const full = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const spare = document.createElement('canvas'); spare.width = W; spare.height = H; const ctx = spare.getContext('2d', { willReadFrequently: true });
  const without = async (gone) => { const at = []; let n = -1; ctx.clearRect(0, 0, W, H);
    await page.render({ canvas: null, canvasContext: ctx, viewport, operationsFilter: (i, l) => { if (l.fnArray[i] !== OPS.showText) return true; at[i] ??= (n += 1); return !gone(at[i]); } }).promise; return ctx.getImageData(0, 0, W, H).data; };
  const letters = []; const lost = [];
  for (const g of glyphs) {
    if (g.isSpace || !g.unicode.trim()) continue; const m = g.matrix; const w = Math.max(g.width, 0.3); const i = 0.1 * w;
    const mark = /^\p{M}+$/u.test(g.unicode); const [l, r, lo, hi] = mark ? [-0.8, w, -0.4, 1.3] : [i, w - i, -0.2, 0.85]; // a vowel or accent sits around the letter before it
    const pts = [[l, lo], [r, lo], [l, hi], [r, hi]].map(([x, y]) => viewport.convertToViewportPoint(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5])); const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const b = [Math.max(0, Math.floor(Math.min(...xs))), Math.max(0, Math.floor(Math.min(...ys))), Math.min(W, Math.ceil(Math.max(...xs))), Math.min(H, Math.ceil(Math.max(...ys)))];
    if (Math.abs(m[0] * m[3] - m[1] * m[2]) < 0.25 && !under(g, marks, 0)) { lost.push(g); continue; } // under half a point tall or wide
    if (b[2] > b[0] && b[3] > b[1]) letters.push({ g, b, stays: !under(g, marks, 0) });
  }
  // letters by place, to find the ones that share a spot
  const cell = 48; const grid = new Map(); letters.forEach((l) => { for (let y = Math.floor(l.b[1] / cell); y <= (l.b[3] - 1) / cell; y += 1) for (let x = Math.floor(l.b[0] / cell); x <= (l.b[2] - 1) / cell; x += 1) { const k = y * 4096 + x; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(l); } });
  const part = (a, b) => a === b || a.normalize('NFKD').includes(b.normalize('NFKD')) || b.normalize('NFKD').includes(a.normalize('NFKD'));
  const again = (a, b) => part(a.g.unicode, b.g.unicode) && Math.hypot(a.g.matrix[4] - b.g.matrix[4], a.g.matrix[5] - b.g.matrix[5]) < 0.08 * Math.hypot(a.g.matrix[2], a.g.matrix[3]); // drawn twice for weight, or a Thai vowel in two parts
  const near = (l) => { const s = new Set(); for (let y = Math.floor(l.b[1] / cell); y <= (l.b[3] - 1) / cell; y += 1) for (let x = Math.floor(l.b[0] / cell); x <= (l.b[2] - 1) / cell; x += 1) for (const o of grid.get(y * 4096 + x)) if (o !== l && o.g.op !== l.g.op && o.b[0] < l.b[2] && o.b[2] > l.b[0] && o.b[1] < l.b[3] && o.b[3] > l.b[1] && !again(l, o)) s.add(o); return [...s]; };
  const shows = (bare, l, others) => { for (let y = l.b[1]; y < l.b[3]; y += 1) for (let x = l.b[0]; x < l.b[2]; x += 1) { const i = (y * W + x) * 4; if ((Math.abs(full[i] - bare[i]) > 16 || Math.abs(full[i + 1] - bare[i + 1]) > 16 || Math.abs(full[i + 2] - bare[i + 2]) > 16) && !others.some((o) => x >= o.b[0] && x < o.b[2] && y >= o.b[1] && y < o.b[3])) return true; } return false; };
  const bare = await without(() => true); const unsure = [];
  for (const l of letters) { if (!l.stays) continue; const others = near(l); if (shows(bare, l, others)) continue; if (!others.length) { window.WHY && console.log('WHY unseen', JSON.stringify([l.g.unicode, l.g.matrix, l.g.width])); lost.push(l.g); continue; } unsure.push({ l, others }); }
  // each group leaves out letters that share no spot with each other
  const groups = [];
  for (const u of unsure) { let k = groups.findIndex((s) => u.others.every((o) => !s.ops.has(o.g.op)) && s.list.every((v) => !v.others.some((o) => o.g.op === u.l.g.op))); if (k < 0) { groups.push({ ops: new Set(), list: [] }); k = groups.length - 1; } groups[k].ops.add(u.l.g.op); groups[k].list.push(u); }
  if (window.WHY && groups.length > 8) console.log('WHY groups', groups.length, unsure.length, JSON.stringify(unsure.slice(0, 5).map((u) => [u.l.g.unicode, u.l.g.op, u.others.map((o) => [o.g.unicode, o.g.op])])));
  if (groups.length > 8) return 'text drawn over text';
  for (const s of groups) { const twins = new Set(s.ops); for (const { l } of s.list) for (const o of letters) if (o !== l && again(l, o)) twins.add(o.g.op); if (s.list.some((u) => u.others.some((o) => twins.has(o.g.op)))) return 'text drawn over text';
    const some = await without((op) => twins.has(op)); for (const { l } of s.list) if (!shows(some, l, [])) { window.WHY && console.log('WHY under text', JSON.stringify([l.g.unicode, l.g.matrix])); lost.push(l.g); } }
  spare.width = 0; return lost;
}

/** Null when the saved page is safe to keep, else why not. `before` are the original page's letters. */
export async function judge(page, before, marks, patchCount) {
  const { OPS } = await getPdfjs(); const after = await glyphsOn(page, true).catch(() => null);
  if (!before || !after) return 'page could not be read';
  // 1. letters: each one left was on the original page in that very place, none is under a mark, none is missing
  const key = (g, dx, dy) => `${g.unicode}@${Math.round(g.matrix[4]) + dx},${Math.round(g.matrix[5]) + dy}`; const at = new Map();
  for (const g of before) { const k = key(g, 0, 0); at.set(k, [...(at.get(k) ?? []), g]); }
  const [vx0, vy0, vx1, vy1] = page.view; const onPage = (g) => { const b = body(g); return b[0] < vx1 && b[2] > vx0 && b[1] < vy1 && b[3] > vy0; };
  let sure = 0;
  for (const g of after) {
    if (under(g, marks, -0.3)) return 'letter left under a mark';
    let ok; for (let dx = -1; dx <= 1 && !ok; dx += 1) for (let dy = -1; dy <= 1 && !ok; dy += 1) ok = (at.get(key(g, dx, dy)) ?? []).find((o) => Math.hypot(o.matrix[4] - g.matrix[4], o.matrix[5] - g.matrix[5]) < 0.35);
    if (!ok) { window.WHY && console.log('WHY moved', JSON.stringify([g.unicode, g.unicode.codePointAt(0)?.toString(16), g.matrix, g.width])); return 'letter moved'; }
    if (under(ok, marks, -0.05)) return 'letter left under a mark'; // where it really was, before its line was moved to the grid
    if (!under(ok, marks, 0.05)) sure += 1;
  }
  if (sure !== before.filter((g) => onPage(g) && !under(g, marks, 0.05)).length) { window.WHY && console.log('WHY missing', sure, before.filter((g) => onPage(g) && !under(g, marks, 0.05)).length, JSON.stringify(before.filter((g) => onPage(g) && !under(g, marks, 0.05) && !after.some((o) => o.unicode === g.unicode && Math.hypot(o.matrix[4] - g.matrix[4], o.matrix[5] - g.matrix[5]) < 0.35)).slice(0, 4).map((g) => [g.unicode, g.matrix, g.width]))); return 'letters missing'; }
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
