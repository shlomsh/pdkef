// Draws every raster copy of the logo from the three SVGs in src/assets/logo/: the tab icons, the home
// screen icons and the share card. Run it by hand after an SVG changes: node scripts/generate-logo-icons.mjs
// Then raise the icons' `?v=` in public/manifest.webmanifest, or an installed app keeps its old icon.
//
// One bird, three drawings, all with the three body strokes: logo.svg from 40px up, logo-small.svg below
// that, and logo-16.svg at 16px, where clarity beats texture. The crest tips and the bill are near-black, so
// every copy that can land on a dark tab bar or wallpaper sits on a white disc (or fills a white square,
// where the phone cuts its own shape). The share card's words are outlines (share-card-words.svg), so it comes out
// the same on any computer.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WHITE = '#fffdf8';
const PAGE = '#faf7f1'; // --color-bg

const drawing = (name) => {
  const svg = readFileSync(path.join(root, 'src/assets/logo', name), 'utf8');
  return svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>'));
};
const art = { large: drawing('logo.svg'), small: drawing('logo-small.svg'), tiny: drawing('logo-16.svg'), words: drawing('share-card-words.svg') };
const forSize = (px) => (px >= 40 ? art.large : px >= 20 ? art.small : art.tiny);

const svg = (viewBox, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${body}</svg>`;
const disc = (px) => svg('-86 -86 172 172', `<circle r="86" fill="${WHITE}"/>${forSize(px)}`);
// Android may cut any shape, so its bird stays inside the centre 80% circle. An iPhone only rounds the corners,
// so there it is larger, and a touch lower to sit level under the crest. A Mac rounds the corners too, but Chrome
// hands it a maskable icon, the largest one: the 1024 is the Mac's, and Android takes the 768 or smaller.
const tile = (px, place) => svg('-100 -100 200 200', `<path fill="${WHITE}" d="M-100-100H100V100H-100Z"/><g transform="${place}">${forSize(px)}</g>`);
const card = svg('0 0 1200 630', `<path fill="${PAGE}" d="M0 0H1200V630H0Z"/><g transform="translate(300 318) scale(2.5)">${art.large}</g>${art.words}`);

const png = (source, width) => sharp(Buffer.from(source), { density: 600 }).resize(width).png({ compressionLevel: 9 }).toBuffer();

/** An .ico holding PNG frames, the form every current browser and crawler reads. */
function ico(frames) {
  const head = Buffer.alloc(6 + 16 * frames.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(frames.length, 4);
  let offset = head.length;
  frames.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size, at);
    head.writeUInt8(size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...frames.map((f) => f.data)]);
}

const save = (file, data) => {
  writeFileSync(path.join(root, file), data);
  console.log(`${file} ${data.length}`);
};

for (const size of [16, 32]) save(`public/icons/favicon-${size}.png`, await png(disc(size), size));
for (const size of [192, 512]) save(`public/icons/icon-${size}.png`, await png(disc(size), size));
const ROUNDED = 'translate(0 3.2) scale(1.064)';
save('public/icons/apple-touch-icon.png', await png(tile(180, ROUNDED), 180));
save('public/icons/icon-1024-maskable.png', await png(tile(1024, ROUNDED), 1024));
save('public/icons/icon-768-maskable.png', await png(tile(768, 'scale(.93)'), 768));
save('public/favicon.ico', ico(await Promise.all([16, 24, 32, 48, 64].map(async (size) => ({ size, data: await png(disc(size), size) })))));
save('src/assets/og-image.jpg', await sharp(await png(card, 1200)).jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toBuffer());
