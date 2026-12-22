import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * What the two practice-document generators share (`generate-practice-form.mjs`, opened in Sign,
 * and `generate-practice-letter.mjs`, opened in Redact): the site's own colours, read from
 * `global.css` when a document is generated, and a picture of the finished page.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
export const GLOBAL_CSS_PATH = path.resolve(here, '../src/styles/global.css');

/**
 * Reads every requested `--custom-property` out of `cssText`'s first top-level `:root { ... }`
 * block. Strict on purpose: throws if there is no `:root` block, or if a requested token is absent
 * or is not a literal `#rrggbb` hex colour, rather than silently drawing the wrong ink. Pure (no
 * filesystem access) so it can be unit-tested against a fabricated stylesheet.
 */
export function readColorTokens(cssText, tokenNames) {
  const rootMatch = cssText.match(/:root\s*\{([\s\S]*?)\n\}/);
  if (!rootMatch) {
    throw new Error("practice document palette: no top-level ':root { ... }' block found in global.css");
  }
  const rootBody = rootMatch[1];
  const resolved = {};
  for (const tokenName of tokenNames) {
    const tokenPattern = new RegExp(`${tokenName}\\s*:\\s*(#[0-9a-fA-F]{6})\\s*;`);
    const match = rootBody.match(tokenPattern);
    if (!match) {
      throw new Error(
        `practice document palette: ${tokenName} is missing from global.css's :root, or is not a `
        + 'literal #rrggbb hex colour (var()/rgba()/color-mix() cannot be resolved here)',
      );
    }
    resolved[tokenName] = match[1].toLowerCase();
  }
  return resolved;
}

/** `#rrggbb` to an `[r, g, b]` triple in the 0-1 range `rgb()` (`@cantoo/pdf-lib`) expects. */
function hexToRgb01(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 0xff) / 255, ((value >> 8) & 0xff) / 255, (value & 0xff) / 255];
}

/** Resolves every role of a `{ role: '--token-name' }` table to a drawable `[r, g, b]` triple. */
export function resolvePalette(cssText, tokens) {
  const hexByToken = readColorTokens(cssText, Object.values(tokens));
  return Object.fromEntries(
    Object.entries(tokens).map(([role, tokenName]) => [role, hexToRgb01(hexByToken[tokenName])]),
  );
}

/**
 * The first page as a WebP `width` pixels wide, drawn by pdf.js in Playwright's Chromium: the same
 * renderer the tools use, and no extra dependency. A throwaway server hands the tab pdf.js and the
 * PDF, because an ES module import needs a real origin.
 */
export async function renderPreview(pdfBytes, { width, quality }) {
  const { chromium } = await import('@playwright/test');
  const pdfjsDir = path.resolve(here, '../node_modules/pdfjs-dist');
  const types = { '.mjs': 'text/javascript', '.pdf': 'application/pdf', '.html': 'text/html' };
  const server = http.createServer((req, res) => {
    const send = (type, body) => { res.writeHead(200, { 'Content-Type': type }); res.end(body); };
    if (req.url === '/') return send(types['.html'], '<!doctype html><title>preview</title>');
    if (req.url === '/page.pdf') return send(types['.pdf'], pdfBytes);
    const file = path.join(pdfjsDir, path.normalize(req.url));
    if (!file.startsWith(pdfjsDir) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    return send(types[path.extname(file)] ?? 'application/octet-stream', fs.readFileSync(file));
  });
  await new Promise((resolve) => { server.listen(0, resolve); });

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`http://localhost:${server.address().port}/`);
    const base64 = await page.evaluate(async (options) => {
      const pdfjs = await import('/build/pdf.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = '/build/pdf.worker.min.mjs';
      const data = await (await fetch('/page.pdf')).arrayBuffer();
      const doc = await pdfjs.getDocument({ data, standardFontDataUrl: '/standard_fonts/' }).promise;
      const first = await doc.getPage(1);
      const viewport = first.getViewport({ scale: options.width / first.getViewport({ scale: 1 }).width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await first.render({ canvas, viewport }).promise;
      return canvas.toDataURL('image/webp', options.quality).split(',')[1];
    }, { width, quality });
    return Buffer.from(base64, 'base64');
  } finally {
    await browser.close();
    server.close();
  }
}
