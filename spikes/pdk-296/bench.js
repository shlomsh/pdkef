// THROWAWAY (PDK-296 go/no-go): today's save against the trial save, same marks, same browser.
import { redactPdf, assemble, paintBoxes } from '/src/tools/redact/lib/redact.js';
import { runSavedFileCheck } from '/src/tools/redact/lib/check/runCheck.ts';
import { readGlyphs } from '/src/tools/redact/lib/readGlyphs.js';
import { getPdfjs } from '/src/editor/adapters/pdf/pdfjsLoader.js';
import { PDFJS_WASM_URL } from '/src/lib/pdf/pdfjsWasm.js';
import { openPdfDoc } from '/src/lib/pdf/openPdfDoc.ts';
import { rasterizePageToJpeg, RASTER_JPEG_QUALITY } from '/src/editor/adapters/pdf/rasterPage.js';
import { renderPageToCanvas } from '/src/lib/pdf/renderPage.js';
import { redactPageContent as loose, Fallback as LooseFallback } from './engine.js';
import { redactPageContent, Fallback } from './strict.js';
import { draw, lettersIn, hiddenText, judge } from './gates.js';
import { readTextItems } from '/src/lib/pdf/pdfTextItems.ts';
import { buildPageText } from '/src/tools/redact/lib/find/pageText.ts';
import { pageGeometryFromPdfJsPage } from '/src/editor/geometry/coords.ts';
import { readSearchablePage } from '/src/tools/redact/lib/find/readSearchablePage.ts';
import { runSavedFileCheck as checkShared } from './check2.ts';
import { rasterScaleFor } from '/src/editor/adapters/pdf/rasterPage.js';
import { getPdfRenderContext } from '/src/lib/pdf/pdfRender.js';
import { strokeInPixels } from '/src/editor/model/strokeGeometry.ts';

const open = async (bytes) => { const pdfjs = await getPdfjs(); return pdfjs.getDocument({ data: bytes.slice(0), wasmUrl: PDFJS_WASM_URL }).promise; };
const rng = (s) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
const bytesOf = (c) => Uint8Array.from(atob(c.toDataURL('image/jpeg', RASTER_JPEG_QUALITY).split(',')[1]), (x) => x.charCodeAt(0));

async function glyphsOf(page) { return (await readGlyphs(await getPdfjs(), page, { invisibleText: true })) ?? []; }
function glyphBox(vp, g, core) {
  const inset = core ? Math.min(0.15, 0.3 * g.width) : 0; const [lo, hi] = core ? [-0.15, 0.7] : [-0.22, 0.9];
  const pts = [[inset, lo], [g.width - inset, lo], [inset, hi], [g.width - inset, hi]].map(([x, y]) => { const m = g.matrix; return vp.convertToViewportPoint(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]); });
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
function wordsOf(vp, glyphs) {
  const words = []; let cur = null;
  for (const g of glyphs) {
    if (g.isSpace || !g.unicode.trim()) { cur = null; continue; }
    const b = glyphBox(vp, g, false); const size = Math.hypot(g.matrix[2], g.matrix[3]);
    if (cur && Math.abs(b[1] - cur.b[1]) < 0.3 * size && b[0] - cur.b[2] < 0.25 * size && cur.b[0] - b[2] < 0.25 * size) { cur.t += g.unicode; cur.b = [Math.min(cur.b[0], b[0]), Math.min(cur.b[1], b[1]), Math.max(cur.b[2], b[2]), Math.max(cur.b[3], b[3])]; } else words.push((cur = { t: g.unicode, b }));
  }
  return words.filter((w) => w.t.length > 3 && w.b[0] > 0 && w.b[1] > 0 && w.b[2] < vp.width && w.b[3] < vp.height);
}
/** `perPage` words a page, the way a person boxes them, blur, blackout and whiteout in turn */
async function makeMarks(doc, pages, perPage, seed, only) {
  const out = []; const r = rng(seed); const types = only ? [only] : ['blackout', 'blur', 'whiteout'];
  for (const i of pages) {
    const page = await doc.getPage(i + 1); const vp = page.getViewport({ scale: 1 }); const words = wordsOf(vp, await glyphsOf(page));
    for (let k = 0; k < perPage; k += 1) {
      const w = words.length ? words[Math.floor(r() * words.length)] : null;
      const [x0, y0, x1, y1] = w ? w.b : [vp.width * (0.1 + 0.6 * r()), vp.height * (0.1 + 0.8 * r()), 0, 0];
      const b = w ? [x0 - 1, y0, x1 + 1, y1] : [x0, y0, x0 + 120, y0 + 16];
      const type = types[out.length % types.length];
      out.push({ id: `m${out.length}`, type, pageIndex: i, left: b[0] / vp.width * 100, top: b[1] / vp.height * 100, width: (b[2] - b[0]) / vp.width * 100, height: (b[3] - b[1]) / vp.height * 100, ...(type === 'whiteout' ? { color: '#ffffff' } : type === 'blackout' ? { color: '#000000' } : { strength: 'medium' }) });
    }
  }
  return out;
}

/** A mark's boxes in PDF points: one for a box, one per step of a brush stroke. */
function boxesOf(e, vp) {
  const flat = (x0, y0, x1, y1) => { const a = vp.convertToPdfPoint(x0, y0), b = vp.convertToPdfPoint(x1, y1); return { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) }; };
  if (!Array.isArray(e.points)) return [flat(e.left / 100 * vp.width, e.top / 100 * vp.height, (e.left + e.width) / 100 * vp.width, (e.top + e.height) / 100 * vp.height)];
  const { points, diameter } = strokeInPixels(e, vp.width, vp.height, 1); const r = diameter / 2;
  return points.map((p, i) => { const q = points[i + 1] ?? p; return flat(Math.min(p[0], q[0]) - r, Math.min(p[1], q[1]) - r, Math.max(p[0], q[0]) + r, Math.max(p[1], q[1]) + r); });
}

/** rasterizePageToJpeg, with the list of what it drew, and the JPEG only when it is wanted. */
/** The check reads every page of the original. It can do that while the save works; a marked page's letters come from its drawing. */
function readAhead(doc, letters) {
  const pages = []; let before = Promise.resolve(); const pdfjs = getPdfjs();
  for (let i = 0; i < doc.numPages; i += 1) pages.push(before = before.then(async () => {
    if (!letters.has(i)) return readSearchablePage(await pdfjs, doc, i, {});
    const page = await doc.getPage(i + 1); const items = (await readTextItems(page)).filter((x) => typeof x.str === 'string'); return { text: buildPageText(i, items), geometry: pageGeometryFromPdfJsPage(page), glyphs: letters.get(i) };
  }));
  for (const p of pages) p.catch(() => {}); return pages.map((p, i) => p.then(async (page) => (letters.has(i) ? { ...page, glyphs: await page.glyphs } : page)));
}
async function startPage(page) {
  const unit = page.getViewport({ scale: 1 }); const v = page.getViewport({ scale: rasterScaleFor(unit.width, unit.height) }); const cv = document.createElement('canvas'); cv.width = v.width; cv.height = v.height;
  const c = getPdfRenderContext(cv, { willReadFrequently: true }); c.fillStyle = '#ffffff'; c.fillRect(0, 0, cv.width, cv.height); return { unit, v, cv, c, list: await draw(page, c, v) };
}
async function drawPage(started, paint, wantsJpeg) {
  const { unit, v, cv, c, list } = await started; await paint(c, v, cv, list); const jpeg = wantsJpeg() ? bytesOf(cv) : null; cv.width = 0; cv.height = 0; return { jpeg, width: unit.width, height: unit.height };
}
/** Runs `work` over the items, two at a time: while one is drawn, pdf.js's worker reads the next. */
const pairs = async (items, work) => { const left = [...items]; await Promise.all([0, 1].map(async () => { while (left.length) await work(left.shift()); })); };

/** opts: { loose: the first trial's engine, no gates; shapes: straight boxes and lines may be cut (default yes) } */
async function trialSave(bytes, elements, t, opts = {}) {
  let at = performance.now(); const lap = (k) => { const n = performance.now(); t[k] = (t[k] ?? 0) + n - at; at = n; };
  window.WHY = !!opts.why; const js = opts.originalDoc ?? await open(bytes); const fallbacks = {}; const stats = {}; let jpegBytes = 0; const covered = new Map(); const before = new Map();
  const wanted = [...new Set(elements.map((e) => e.pageIndex))].sort((a, b) => a - b);
  const told = new Map(); const letters = new Map(wanted.map((i) => [i, new Promise((ok) => told.set(i, ok))])); const originals = opts.originalDoc && readAhead(js, letters);
  // A second round only when a gate turned a page down: that page is drawn whole, the rest is written again.
  for (let round = 0; ; round += 1) {
    const { doc } = await openPdfDoc(bytes.slice(0), { updateMetadata: false, repair: true, report: false }); lap('open'); const inPlace = new Map(); jpegBytes = 0;
    // The next page is drawn while this one is worked on: two are held at most.
    const todo = wanted.filter((i) => !covered.has(i)); let ahead = null; const start = (i) => { if (i === undefined) return null; const p = js.getPage(i + 1).then(startPage); p.catch(() => {}); return p; };
    for (const [k, i] of todo.entries()) {
      const drawn = ahead ?? start(i); ahead = start(todo[k + 1]);
      const els = elements.filter((e) => e.pageIndex === i); const page = await js.getPage(i + 1); const lib = doc.getPage(i); const vp1 = page.getViewport({ scale: 1 }); at = performance.now();
      let plan = null; const refuse = (why) => { plan = null; fallbacks[i + 1] = why; };
      if (!fallbacks[i + 1]) {
        try { const [x0, y0, x1, y1] = page.view; plan = (opts.loose ? loose : redactPageContent)(doc, lib, els.flatMap((e) => boxesOf(e, vp1)), { x0, y0, x1, y1 }, opts); }
        catch (e) { refuse(e instanceof Fallback || e instanceof LooseFallback ? e.message : `CRASH ${e.message}`); }
        lap('remove');
      }
      const cuts = [];
      const picture = await drawPage(drawn, async (c, v, cv, list) => {
        lap('draw');
        if (!before.has(i)) { const read = await lettersIn(page, list, false).catch(() => null); before.set(i, read); told.get(i)(read); lap('letters'); }
        if (plan && !opts.loose) {
          const found = before.get(i) ? await hiddenText(page, before.get(i), v, cv, plan.marks) : 'page could not be read';
          if (typeof found === 'string') refuse(found);
          else if (found.length) { // take them out as well, and hold the saved page to that
            const gone = new Set(found); before.set(i, before.get(i).filter((g) => !gone.has(g))); stats.unseen = (stats.unseen ?? 0) + found.length; const [x0, y0, x1, y1] = page.view;
            try { plan = redactPageContent(doc, lib, plan.marks, { x0, y0, x1, y1 }, { ...opts, unseen: found.map((g) => [g.matrix[4], g.matrix[5], g.unicode]) }); } catch (e) { refuse(e instanceof Fallback ? e.message : `CRASH ${e.message}`); }
          }
          lap('hidden');
        }
        await paintBoxes(c, v, cv, els); lap('paint'); if (!plan) return;
        for (const p of plan.patches) {
          const a = v.convertToViewportPoint(p.x0, p.y0), b = v.convertToViewportPoint(p.x1, p.y1);
          const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0])) - 1), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1])) - 1), x1 = Math.min(cv.width, Math.ceil(Math.max(a[0], b[0])) + 1), y1 = Math.min(cv.height, Math.ceil(Math.max(a[1], b[1])) + 1);
          const piece = document.createElement('canvas'); piece.width = x1 - x0; piece.height = y1 - y0; piece.getContext('2d', { willReadFrequently: true }).drawImage(cv, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
          const o = v.convertToPdfPoint(x0, y1), r = v.convertToPdfPoint(x1, y1), u = v.convertToPdfPoint(x0, y0);
          cuts.push({ jpeg: bytesOf(piece), m: [r[0] - o[0], r[1] - o[1], u[0] - o[0], u[1] - o[1], o[0], o[1]] });
        }
      }, () => !plan); lap('cut');
      if (!plan) { covered.set(i, picture); continue; }
      for (const [k, v] of Object.entries(plan.stats)) stats[k] = (stats[k] ?? 0) + v;
      plan.commit(); inPlace.set(i, { marks: plan.marks, n: cuts.length });
      for (const { jpeg, m } of cuts) { jpegBytes += jpeg.length; const img = await doc.embedJpg(jpeg); const name = lib.node.newXObject('PdkPic', img.ref); await img.embed(); lib.node.addContentStream(doc.context.register(doc.context.flateStream(`/PdkPic BMC q ${m.map((x) => x.toFixed(4)).join(' ')} cm ${name} Do Q EMC\n`))); }
      lap('write');
    }
    const out = await assemble(doc, covered); lap('assemble');
    let refused = 0; let savedTask, check; const looked = new Map();
    if (!opts.loose && !opts.nogate && inPlace.size) {
      savedTask = (await getPdfjs()).getDocument({ data: out.slice(0), wasmUrl: PDFJS_WASM_URL }); const saved = await savedTask.promise;
      const wait = new Map(); for (const i of inPlace.keys()) looked.set(i, new Promise((ok) => wait.set(i, ok)));
      check = opts.check?.(out, [...covered.keys()], { savedTask, looked, originals }); check?.catch(() => {});
      await pairs(inPlace, async ([i, { marks, n }]) => { let why, solid = false; try { const seen = await judge(await saved.getPage(i + 1), before.get(i), marks, n, elements.filter((e) => e.pageIndex === i)); why = seen.why; solid = seen.solid; } catch (e) { why = `CRASH gate ${e.message}`; } wait.get(i)(solid); if (why) { fallbacks[i + 1] = `gate: ${why}`; refused += 1; } });
      if (refused) { await check?.catch(() => {}); check = undefined; await savedTask.destroy(); savedTask = undefined; } lap('gates');
    }
    if (!refused) { if (!opts.originalDoc) await js.loadingTask.destroy(); return { out, savedTask, looked, check: check ?? opts.check?.(out, [...covered.keys()], { originals }), picturePages: [...covered.keys()], fallbacks, stats, jpegBytes }; }
  }
}

const pixels = async (page, paint) => { const scale = 2; const c = await renderPageToCanvas(page, { scale, offscreen: true }); const ctx = c.getContext('2d'); if (paint) await paint(ctx, page.getViewport({ scale }), c); return ctx.getImageData(0, 0, c.width, c.height); };

/** Independent of the removal: pdf.js reads the saved file again. */
async function audit(original, saved, elements, picturePages) {
  const a = await open(original), b = await open(saved); const OPS = (await getPdfjs()).OPS; const res = { leaks: 0, keptChars: 0, chars: 0, lost: 0, badPixels: 0, pages: [] };
  for (const i of new Set(elements.map((e) => e.pageIndex))) {
    const pa = await a.getPage(i + 1), pb = await b.getPage(i + 1); const vp = pa.getViewport({ scale: 1 }); const vb = pb.getViewport({ scale: 1 });
    const els = elements.filter((e) => e.pageIndex === i); const marks = els.map((e) => [e.left / 100 * vp.width, e.top / 100 * vp.height, (e.left + e.width) / 100 * vp.width, (e.top + e.height) / 100 * vp.height]);
    const under = (v, g, eps) => { const q = glyphBox(v, g, true); return marks.some((m) => q[0] < m[2] - eps && q[2] > m[0] + eps && q[1] < m[3] - eps && q[3] > m[1] + eps); };
    const ga = (await glyphsOf(pa)).filter((g) => g.unicode.trim()), gb = (await glyphsOf(pb)).filter((g) => g.unicode.trim());
    const leaks = gb.filter((g) => under(vb, g, 0.02)).length; const should = ga.filter((g) => !under(vp, g, -0.02));
    const at = (g) => `${g.unicode}@${Math.round(g.matrix[4] * 5)},${Math.round(g.matrix[5] * 5)}`; const near = (set, g) => { for (const dx of [0, -1, 1]) for (const dy of [0, -1, 1]) if (set.has(`${g.unicode}@${Math.round(g.matrix[4] * 5) + dx},${Math.round(g.matrix[5] * 5) + dy}`)) return true; return false; };
    const set = new Set(gb.map(at)); const missing = should.filter((g) => !near(set, g)).length;
    // drawings: pdf.js's own path boxes and images
    let shapes = 0; const list = await pb.getOperatorList({ annotationMode: 0 }); const st = []; let ctm = [1, 0, 0, 1, 0, 0]; const comp = (p, q) => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];
    let images = 0; list.fnArray.forEach((fn, k) => { const ar = list.argsArray[k]; if (fn === OPS.save) st.push(ctm); else if (fn === OPS.restore) ctm = st.pop() ?? ctm; else if (fn === OPS.transform) ctm = comp(ctm, ar); else if (fn === OPS.paintFormXObjectBegin) { st.push(ctm); if (ar[0]) ctm = comp(ctm, ar[0]); } else if (fn === OPS.paintFormXObjectEnd) ctm = st.pop() ?? ctm; else if (/^paint.*Image/.test(Object.keys(OPS).find((n) => OPS[n] === fn))) { const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => vb.convertToViewportPoint(ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5])); const q = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))]; if (marks.some((m) => q[0] < m[2] - 0.5 && q[2] > m[0] + 0.5 && q[1] < m[3] - 0.5 && q[3] > m[1] + 0.5)) images += 1; } });
    const A = await pixels(pa, (c, v, cv) => paintBoxes(c, v, cv, els)), B = await pixels(pb); let bad = 0; const cells = new Map();
    if (A.width === B.width && A.height === B.height) { for (let k = 0; k < A.data.length; k += 4) if (Math.max(Math.abs(A.data[k] - B.data[k]), Math.abs(A.data[k + 1] - B.data[k + 1]), Math.abs(A.data[k + 2] - B.data[k + 2])) > 96) { bad += 1; const px = (k / 4) % A.width, py = Math.floor(k / 4 / A.width); const c = `${Math.floor(px / 40) * 20},${Math.floor(py / 40) * 20}`; cells.set(c, (cells.get(c) ?? 0) + 1); } } else bad = -1;
    res.leaks += leaks; res.chars += should.length; res.keptChars += should.length - missing; res.badPixels = Math.max(res.badPixels, bad / (A.width * A.height) * 1e6);
    res.pages.push({ page: i + 1, picture: picturePages.includes(i), leaks, should: should.length, missing, images, badPx: bad, worst: [...cells].sort((x, y) => y[1] - x[1]).slice(0, 3) });
  }
  return res;
}

const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
window.bench = async ({ opts = {}, url, pages, perPage = 3, seed = 7, reps = 1, auditIt = true, give = false, only }) => {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer()); const js = await open(bytes); const n = js.numPages;
  const chosen = pages === 'all' ? [...Array(n).keys()] : [...Array(Math.min(n, pages)).keys()];
  const elements = await makeMarks(js, chosen, perPage, seed, only); const res = { bytes: bytes.length, pages: n, marked: chosen.length };
  let jsA, jsB; const check = async (out, picturePages, shared) => { const s = performance.now(); let r; try { r = await (shared ? checkShared : runSavedFileCheck)({ ...shared, originalDoc: shared ? jsB : jsA, savedBytes: out, originalBytes: bytes, boxes: elements.map((e) => ({ ...e })), extraTerms: [], picturePages }); } catch (e) { return { ms: performance.now() - s, err: String(e).slice(0, 200) }; } return { ms: performance.now() - s, unsolid: r.unsolidPages.length, structure: { hidden: r.structure?.hiddenPages, notPic: r.structure?.notOnlyPicture?.length, undrawn: r.structure?.undrawnParts?.length, form: r.structure?.unshownFormParts?.length } }; };
  const today = [], trial = []; let outA, outB, tr;
  for (let k = 0; k < reps; k += 1) {
    for (const which of k % 2 ? ['b', 'a'] : ['a', 'b']) {
      if (which === 'a') jsA = await open(bytes); else jsB = await open(bytes);
      const s = performance.now();
      if (which === 'a') { const { blob } = await redactPdf(bytes.slice().buffer, elements); outA = new Uint8Array(await blob.arrayBuffer()); const save = performance.now() - s; today.push({ save, ...(await check(outA, chosen)) }); }
      else { const t = {}; tr = await trialSave(bytes.slice().buffer, elements, t, { ...opts, check, originalDoc: jsB }); outB = tr.out; const save = performance.now() - s; trial.push({ save, t, ...(await tr.check), ms: performance.now() - s - save }); }
    }
  }
  const med = (l, k) => l.map((x) => x[k]).sort((a, b) => a - b)[Math.floor(l.length / 2)];
  res.today = { save: med(today, 'save'), check: med(today, 'ms'), size: outA.length, last: today.at(-1) };
  res.trial = { save: med(trial, 'save'), check: med(trial, 'ms'), size: outB.length, last: trial.at(-1), fallbacks: tr.fallbacks, stats: tr.stats, jpegBytes: tr.jpegBytes };
  if (auditIt) res.audit = await audit(bytes, outB, elements, tr.picturePages);
  if (give) { res.out = b64(outB); res.outToday = b64(outA); res.elements = elements; }
  return res;
};
window.ready = true;
/** One hostile file: the same mark, over x 100-300 and y 690-715 in the page's own points, as each kind of mark. */
window.evil = async (url, opts = {}, kinds = ['blackout', 'blur', 'whiteoutStroke', 'blurStroke']) => {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer()); const out = { files: {}, fb: {} }; const js = await open(bytes); const vp = (await js.getPage(1)).getViewport({ scale: 1 });
  const at = (x, y) => { const p = vp.convertToViewportPoint(x, y); return [p[0] / vp.width * 100, p[1] / vp.height * 100]; };
  const a = at(100, 690), b = at(300, 715), left = Math.min(a[0], b[0]), top = Math.min(a[1], b[1]), width = Math.abs(a[0] - b[0]), height = Math.abs(a[1] - b[1]);
  for (const type of kinds) {
    const el = { id: 'm', type, pageIndex: 0, left, top, width, height, color: type === 'blackout' ? '#000000' : '#ffffff', strength: 'medium' };
    if (/Stroke/.test(type)) Object.assign(el, { sizePt: 25, points: [at(112.5, 702.5), at(200, 702.5), at(287.5, 702.5)] });
    const r = await trialSave(bytes.slice(), [el], {}, opts); await r.savedTask?.destroy(); out.files[type] = b64(r.out); if (r.fallbacks[1]) out.fb[type] = r.fallbacks[1];
  } return out; };
/** One save (and its check) alone, so its memory can be read from outside. */
window.prep = async ({ url, pages, opts }) => { const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer()); const js = await open(bytes); const n = js.numPages; const chosen = pages === 'all' ? [...Array(n).keys()] : [...Array(Math.min(n, pages)).keys()]; window.job = { opts, bytes, js, chosen, elements: await makeMarks(js, chosen, 3, 7) }; return { n, marked: chosen.length }; };
window.saveOnly = async (which) => { const { bytes, chosen, elements } = window.job; const s = performance.now(); let out, pics = chosen; if (which === 'today') out = new Uint8Array(await (await redactPdf(bytes.slice().buffer, elements)).blob.arrayBuffer()); else { const r = await trialSave(bytes.slice().buffer, elements, {}, { ...window.job.opts, originalDoc: window.job.js, check: (o, p, shared) => checkShared({ ...shared, originalDoc: window.job.js, savedBytes: o, originalBytes: bytes, boxes: elements, extraTerms: [], picturePages: p }) }); out = r.out; pics = r.picturePages; window.job.check = r.check; } window.job.out = out; window.job.pics = pics; return { size: out.length, ms: performance.now() - s, pics: pics.length }; };
window.checkOnly = async () => { const { bytes, js, elements, out, pics } = window.job; const s = performance.now(); if (window.job.check) await window.job.check; else await runSavedFileCheck({ originalDoc: js, savedBytes: out, originalBytes: bytes, boxes: elements, extraTerms: [], picturePages: pics }); return performance.now() - s; };
