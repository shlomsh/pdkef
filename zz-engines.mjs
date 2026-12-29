import * as pw from 'playwright'; import { createHash } from 'node:crypto'; import { readFileSync } from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
const doc = await PDFDocument.create(); const f = await doc.embedFont(StandardFonts.Helvetica); const N = 10;
for (let p = 0; p < N; p++) { const g = doc.addPage([612, 792]); g.drawRectangle({ x: 300, y: 60, width: 200, height: 90, color: rgb(0.2, 0.5, 0.8) }); for (let i = 0; i < 40; i++) g.drawText(i === 6 ? `ZQ${p}K` : 'Peter agreed to pay the invoice before the end of the month and signed it', { x: 72, y: 740 - i * 17, size: 12, font: f }); }
const buffer = Buffer.from(await doc.save());
for (const name of process.argv.slice(2)) {
  const b = await pw[name].launch(); const got = {};
  for (const mode of ['without', 'worker', 'worker']) {
    const c = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, serviceWorkers: 'block' });
    await c.addInitScript((off) => { window.zz = { here: 0, sent: 0, back: 0 }; const d = HTMLCanvasElement.prototype.toDataURL; HTMLCanvasElement.prototype.toDataURL = function (...a) { if (a[0] === 'image/jpeg' && this.width > 1000) zz.here++; return d.apply(this, a); };
      const W = Worker; window.Worker = class extends W { constructor(...a) { super(...a); if (String(a[0]).includes('jpeg')) this.addEventListener('message', (e) => { if (e.data.jpeg) zz.back++; }); } postMessage(...a) { if (a[0]?.pixels) zz.sent++; return super.postMessage(...a); } }; if (off) delete window.OffscreenCanvas; }, mode === 'without');
    const page = await c.newPage(); page.setDefaultTimeout(20000); await page.goto('http://localhost:4173/redact/'); await page.locator('[data-tool-page] #app astro-island[client="load"]:not([ssr])').first().waitFor();
    await page.locator('input[type=file]').first().setInputFiles({ name: 'a.pdf', mimeType: 'application/pdf', buffer }); await page.locator('[data-page-wrapper] canvas').first().waitFor(); const bar = page.getByRole('toolbar', { name: 'PDF redaction' });
    for (let p = 0; p < N; p++) { await bar.getByRole('button', { name: p % 2 ? 'Blur' : 'Blackout', exact: true }).click(); const a = page.locator('.redact-draw-area').nth(p); await a.scrollIntoViewIfNeeded(); await a.evaluate((el) => { const q = el.getBoundingClientRect(); window.scrollBy(0, q.top + q.height * 0.2 - innerHeight * 0.6); }); const q = await a.boundingBox(); await page.mouse.move(q.x + q.width * 0.1, q.y + q.height * 0.178); await page.mouse.down(); await page.mouse.move(q.x + q.width * 0.3, q.y + q.height * 0.2, { steps: 4 }); await page.mouse.up(); await page.waitForFunction((n) => document.querySelectorAll('[data-redact-box-id]').length >= n, 1); }
    const d = page.waitForEvent('download'); await bar.getByRole('button', { name: 'Download', exact: true }).click(); const bytes = readFileSync(await (await d).path()); console.log(name, mode, createHash('sha256').update(bytes).digest('hex').slice(0, 12), bytes.length, JSON.stringify(await page.evaluate(() => zz)), await page.locator('[data-redact-box-id]').count()); await c.close(); }
  await b.close(); }
