import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from './generate-precache-manifest.mjs';
import { pageHash } from './pageHash.mjs';

const script = fileURLToPath(new URL('./generate-precache-manifest.mjs', import.meta.url));
const page = (body) => `<!doctype html><html><head>${body}</head><body></body></html>`;

// A small build output: the home page (shell), one tool page with a lazily imported chunk, the
// online-only Drive page, a runtime-only font, and the placeholders the generator stamps.
const DIST = {
  'index.html': page(
    '<link rel="stylesheet" href="/_astro/app.css"><link rel="icon" href="/favicon.svg"><link rel="manifest" href="/manifest.webmanifest"><script type="module" src="/_astro/app.js"></script>',
  ),
  'sign/index.html': page('<script type="module" src="/_astro/sign.js"></script>'),
  'drive/index.html': page('<script type="module" src="/_astro/drive.js"></script>'),
  'about/index.html': page('<p>Build __BUILD_ID__</p>'),
  '_astro/app.js': 'export const app = 1;',
  '_astro/app.css': 'body{margin:0}',
  '_astro/sign.js': 'export const sign = () => import("./signChunk.js");',
  '_astro/signChunk.js': 'export const chunk = 1;',
  '_astro/drive.js': 'export const drive = 1;',
  'favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
  'manifest.webmanifest': '{"name":"pdkef"}',
  'fonts/Unused-Regular.ttf': 'font bytes',
  'sw.js': 'const BUILD = "__BUILD_ID__";\n// --- Web Share Target\nconst handleShareTarget = () => "kept-on-device";\n// --- End of Web Share Target\n',
};

let work;
let manifest;
let distDir;

let cliRun;

// The one real CLI run: the script as `node scripts/generate-precache-manifest.mjs` in a work dir.
beforeAll(() => {
  work = plant(VERCEL_HEADERS);
  cliRun = spawnSync(process.execPath, [script], { cwd: work, encoding: 'utf8' });
  manifest = readManifest(work);
  distDir = path.join(work, 'dist');
});

const VERCEL_HEADERS = [{ source: '/(.*)', headers: [{ key: 'Content-Security-Policy', value: "connect-src 'self'" }] }];
const extraWorkDirs = [];

// The generator rewrites dist/ in place, so each run gets its own work dir: DIST, plus a
// vercel.json with `headers` beside it. Returns the dir and the manifest.
function plant(headers) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'precache-manifest-'));
  for (const [file, content] of Object.entries(DIST)) {
    fs.mkdirSync(path.dirname(path.join(dir, 'dist', file)), { recursive: true });
    fs.writeFileSync(path.join(dir, 'dist', file), content);
  }
  fs.writeFileSync(path.join(dir, 'vercel.json'), JSON.stringify({ headers }));
  return dir;
}

const readManifest = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'dist', 'precache-manifest.json'), 'utf8'));

function generate(headers) {
  const dir = plant(headers);
  main({ cwd: dir, log: () => {} });
  return { work: dir, manifest: readManifest(dir) };
}

afterAll(() => {
  for (const dir of [work, ...extraWorkDirs]) fs.rmSync(dir, { recursive: true, force: true });
});

it('the CLI run prints its summary line and exits 0', () => {
  expect(cliRun.status).toBe(0);
  expect(cliRun.stdout).toMatch(/Precache manifest: \d+ shell files/);
});

describe('generate-precache-manifest', () => {
  it('writes the share-only worker from the share block of sw.js, outside the precache', () => {
    const shareOnly = fs.readFileSync(path.join(distDir, 'share-sw.js'), 'utf8');

    expect(shareOnly).toContain('kept-on-device');
    expect(shareOnly).not.toContain('__BUILD_ID__');
    expect(Object.keys(manifest.hashes)).not.toContain('/share-sw.js');
  });

  it('lists the home page, its assets and its icon links in the shell the worker installs', () => {
    expect(manifest.version).toBe(2);
    expect(manifest.shell).toEqual(
      expect.arrayContaining(['/', '/_astro/app.js', '/_astro/app.css', '/favicon.svg', '/manifest.webmanifest']),
    );
  });

  it('lists each page with its own scripts and the chunks it imports lazily', () => {
    expect(manifest.pages['/sign/']).toEqual(['/sign/', '/_astro/sign.js', '/_astro/signChunk.js']);
  });

  it('keeps the online-only Drive page, its chunks, the manifest, the worker and runtime-only fonts out of the install', () => {
    const everything = [...manifest.shell, ...Object.values(manifest.pages).flat()];
    expect(manifest.pages['/drive/']).toBeUndefined();
    expect(everything).not.toContain('/_astro/drive.js');
    expect(everything).not.toContain('/precache-manifest.json');
    expect(everything).not.toContain('/sw.js');
    expect(everything).not.toContain('/fonts/Unused-Regular.ttf');
  });

  it('hashes every precached URL that is not content-hashed under /_astro/, and lists every font', () => {
    expect(Object.keys(manifest.hashes).sort()).toEqual(
      ['/', '/about/', '/favicon.svg', '/fonts/Unused-Regular.ttf', '/manifest.webmanifest', '/sign/'].sort(),
    );
  });

  // PDK-146: a code identity for every precached /_astro/ file; `hashes` must stay free of them (it switches on refuse-and-retry).
  it('records "<hash16>:<bytes>" in codeChecks for every precached /_astro/ file, and for nothing else', () => {
    const astro = [...manifest.shell, ...Object.values(manifest.pages).flat()].filter((url) => url.startsWith('/_astro/'));
    expect(Object.keys(manifest.codeChecks).sort()).toEqual([...new Set(astro)].sort());
    for (const [url, value] of Object.entries(manifest.codeChecks)) {
      const bytes = fs.readFileSync(path.join(distDir, url));
      expect(value).toBe(`${pageHash(bytes)}:${bytes.length}`);
    }
    expect(manifest.codeChecks['/_astro/signChunk.js']).toMatch(/^[0-9a-f]{16}:\d+$/);
    expect(Object.keys(manifest.hashes).filter((url) => url.startsWith('/_astro/'))).toEqual([]);
  });

  it('stamps one build id into the manifest, the worker and the about page', () => {
    const worker = fs.readFileSync(path.join(distDir, 'sw.js'), 'utf8');
    const about = fs.readFileSync(path.join(distDir, 'about', 'index.html'), 'utf8');
    expect(manifest.build).toMatch(/\S/);
    expect(worker).toContain(manifest.build);
    expect(about).toContain(manifest.build);
    expect(worker).not.toContain('__BUILD_ID__');
    expect(about).not.toContain('__BUILD_ID__');
  });

  // MEM-32: the worker reuses a page's unchanged bytes only from a build served with the same headers.
  it('fingerprints vercel.json\'s response headers in the manifest and the build id', () => {
    expect(manifest.headers).toMatch(/^[0-9a-f]{16}$/);
    const { work: dir, manifest: changed } = generate([{ source: '/(.*)', headers: [{ key: 'Content-Security-Policy', value: "connect-src 'self' https://example.test" }] }]);
    extraWorkDirs.push(dir);
    expect(changed.headers).not.toBe(manifest.headers);
    expect(changed.build).not.toBe(manifest.build);
  });
});
