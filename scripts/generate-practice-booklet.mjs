import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { DOCUMENT_META, FOOTER, MARGIN, PAGES, PAGE_SIZE, VIEWS } from './practice-booklet-content.mjs';
import { createPracticeDocument } from './practice-document-kit.mjs';

/**
 * Draws the practice booklet and the practice pictures (`practice-booklet-content.mjs` says what they
 * are). Run `npm run generate:practice-booklet` after any change here, in the content, in the shared kit
 * or to the palette. The pictures carry a photo's grain, so they weigh what a photo does and Compress has
 * something to do. `sharp` comes with astro; its JPEG bytes may differ between machines, so the committed
 * files are the ones that ship and the test reads them back.
 */

const OUTPUT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/images/practice');
export const PICTURE_SIZE = [1200, 800];
export const LARGE_PICTURE_SIZE = [2400, 1600];
const QUALITY = 86;

/** The same numbers on every run, so two runs draw the same stars and grain. */
function seeded(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** One hill, 1200 by 800 in its own units, under the given sky. */
function viewSvg({ sky, hills, light, stars }, [width, height]) {
  const next = seeded(7);
  const pine = (x, y, size) => `<path d="M${x} ${y - size}l${size * 0.3} ${size * 0.45}h${-size * 0.12}l${size * 0.2} ${size * 0.4}h${-size * 0.76}l${size * 0.2} ${-size * 0.4}h${-size * 0.12}z"/>`;
  const starDots = stars
    ? Array.from({ length: 90 }, () => `<circle cx="${(next() * 1200).toFixed(1)}" cy="${(next() * 430).toFixed(1)}" r="${(0.8 + next() * 1.6).toFixed(1)}"/>`).join('')
    : '';
  const [far, middle, near] = hills;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 1200 800">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset=".7" stop-color="${sky[1]}"/></linearGradient>
      <radialGradient id="glow"><stop offset="0" stop-color="${light.color}" stop-opacity=".75"/><stop offset="1" stop-color="${light.color}" stop-opacity="0"/></radialGradient>
    </defs>
    <path d="M0 0h1200v800H0z" fill="url(#sky)"/>
    <g fill="#fff">${starDots}</g>
    <circle cx="${light.x * 1200}" cy="${light.y * 800}" r="${light.r * 1200 * 3.4}" fill="url(#glow)"/>
    <circle cx="${light.x * 1200}" cy="${light.y * 800}" r="${light.r * 1200}" fill="${light.color}"/>
    <path d="M0 520C140 430 260 400 380 450S600 560 760 470 1040 380 1200 470V800H0z" fill="${far}"/>
    <path d="M0 610C200 520 380 540 560 590S940 640 1200 540V800H0z" fill="${middle}"/>
    <g fill="${near}">${[[150, 610, 120], [215, 622, 90], [930, 640, 130], [1005, 630, 100], [1075, 625, 140]].map((tree) => pine(...tree)).join('')}
      <path d="M0 700C260 600 520 640 700 680S1040 720 1200 640V800H0z"/></g>
    <path d="M560 800C600 740 700 730 660 690S560 640 600 598" fill="none" stroke="${sky[1]}" stroke-opacity=".55" stroke-width="12" stroke-linecap="round"/>
  </svg>`;
}

async function drawView(view, size) {
  const [width, height] = size;
  const next = seeded(11);
  const { data } = await sharp(Buffer.from(viewSvg(view, size))).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let at = 0; at < data.length; at += 3) {
    const grain = Math.round((next() + next() - 1) * 14);
    for (let channel = at; channel < at + 3; channel += 1) data[channel] = Math.min(255, Math.max(0, data[channel] + grain));
  }
  return sharp(data, { raw: { width, height, channels: 3 } }).jpeg({ quality: QUALITY }).toBuffer();
}

/** Builds the booklet around the given JPEGs, by view name. No side effects. */
export async function buildPracticeBooklet(pictures) {
  const { pdf, pen: firstPen, addPage } = await createPracticeDocument({
    meta: DOCUMENT_META,
    producer: 'PDkef practice booklet generator',
    date: new Date('2026-12-26T09:00:00Z'),
    pageSize: PAGE_SIZE,
    margin: MARGIN,
  });
  const views = new Map();
  for (const [name, bytes] of Object.entries(pictures)) views.set(name, await pdf.embedJpg(bytes));

  PAGES.forEach(({ heading, view, lines }, index) => {
    const pen = index === 0 ? firstPen : addPage();
    const page = pdf.getPage(index);
    const width = pen.right - pen.left;
    const height = (width * PICTURE_SIZE[1]) / PICTURE_SIZE[0];
    pen.text(heading, pen.left, 108, { size: 34, bold: true });
    pen.rule(pen.left, pen.right, 128, { role: 'accent', thickness: 1 });
    if (view) page.drawImage(views.get(view), { x: pen.left, y: PAGE_SIZE[1] - 156 - height, width, height });
    const top = view ? 156 + height + 40 : 176;
    lines.forEach((line, row) => pen.text(line, pen.left, top + row * 25, { size: 15 }));
    pen.footer({ disclaimer: FOOTER, source: 'PDkef practice booklet' });
  });
  return pdf.save({ updateFieldAppearances: false });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const write = (name, bytes) => {
    fs.writeFileSync(path.join(OUTPUT_DIR, name), bytes);
    console.log(`Wrote ${name} (${bytes.length} bytes)`);
  };
  const pictures = {};
  for (const [name, view] of Object.entries(VIEWS)) pictures[name] = await drawView(view, PICTURE_SIZE);
  for (const name of ['morning', 'noon', 'evening']) write(`${name}.jpg`, pictures[name]);
  write('evening-large.jpg', await drawView(VIEWS.evening, LARGE_PICTURE_SIZE));
  write('booklet.pdf', await buildPracticeBooklet(pictures));
}
