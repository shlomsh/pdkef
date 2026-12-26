/*
 * PDK-268: a tool page names its island's file, but the browser learns of the shared files
 * that file imports (`tools-common.js`, `editor-core.js`, two of the largest) only after downloading and reading
 * it, so they start a whole step late. After the build, each tool page names those files in its head with
 * `<link rel="modulepreload">`. They are files the page loads anyway, so no request is added.
 *
 * Only the files the page does not name already: preloading every script made them compete with the stylesheets
 * and pushed the first paint back 0.2 to 0.4 s on a slow phone.
 *
 * Pure decisions first, then one thin function that reads dist and writes the pages.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isToolPage } from './check-request-count.mjs';
import { isEntry } from './is-entry.mjs';
import { pageEntries, staticClosure, toPublicUrl } from './precacheClosure.mjs';

/** The scripts a page loads at once but does not name: what its entries import, at any depth. */
export function lateScripts(html, view) {
  const named = pageEntries(html);
  return [...staticClosure(view, named)].map(toPublicUrl).filter((url) => !named.includes(url)).sort();
}

/** The page with a modulepreload link for each url at the end of its head, after the stylesheets that hold the first paint. */
export function addPreloads(html, urls) {
  const at = html.indexOf('</head>');
  return html.slice(0, at) + urls.map((url) => `<link rel="modulepreload" href="${url}">`).join('') + html.slice(at);
}

/** Writes the links into dist's tool pages. `without` lists the tool pages that had no script to name. */
export function preloadLateScripts(distDir) {
  const paths = fs.readdirSync(distDir, { recursive: true }).map((file) => file.split(path.sep).join('/'));
  const read = (relative) => fs.readFileSync(path.join(distDir, relative), 'utf8');
  const files = new Map(paths.filter((p) => /\.m?js$/.test(p)).map((p) => [p, read(p)]));
  const view = { files, paths: new Set(paths) };
  let changed = 0;
  const without = [];
  for (const page of paths.filter((p) => p.endsWith('.html'))) {
    const html = read(page);
    if (!isToolPage(html)) continue;
    const late = lateScripts(html, view);
    if (late.length === 0) { without.push(page); continue; }
    fs.writeFileSync(path.join(distDir, page), addPreloads(html, late));
    changed++;
  }
  return { changed, without };
}

if (isEntry(import.meta.url)) {
  const { changed, without } = preloadLateScripts(path.resolve(process.argv[2] ?? 'dist'));
  // Every tool's file imports tools-common, so a tool page with nothing to name means the build output is no longer what this reads.
  if (changed === 0 || without.length > 0) {
    console.error(`Late scripts: no script to preload on ${without.join(', ') || 'any page'}; scripts/preloadLateScripts.mjs no longer matches what the build emits, or already ran on this dist.`);
    process.exit(1);
  }
  console.log(`Late scripts: ${changed} tool pages name the shared scripts their tool imports.`);
}
