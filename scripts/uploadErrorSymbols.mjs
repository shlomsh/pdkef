// PDK-147: error tracking symbols. After every step that rewrites built JS (none do today) and before the precache
// manifest hashes dist/, this stamps the built .js with PostHog chunk ids (deterministic, offline), uploads the
// source maps the server does not already have (only when the real credentials are in the environment, i.e. Vercel
// Production) and deletes every .map, because maps are never served.
// A file named by its content (/_astro/: the workers) is never stamped: the build already named it, and a name must
// always mean the same bytes, or a device that saved the file keeps a different copy under it (2026-12-14). Their
// labels would not help anyway: a page reads only its own chunk ids, never a worker's. The build stops if one is.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Always the same placeholders, so local, CI and Vercel inject identical bytes. The CLI wants a key shaped like
// phx_ even though inject sends nothing; the host is a closed port so a surprise network call fails loudly.
export const INJECT_ENV = { POSTHOG_CLI_API_KEY: 'phx_unused', POSTHOG_CLI_PROJECT_ID: '0', POSTHOG_CLI_HOST: 'http://127.0.0.1:9' };
const UPLOAD_KEYS = ['POSTHOG_CLI_API_KEY', 'POSTHOG_CLI_PROJECT_ID', 'POSTHOG_CLI_HOST'];

/** The real credentials, or null when any is missing or blank (every build outside Vercel Production). */
export function uploadEnv(env) {
  const picked = {};
  for (const key of UPLOAD_KEYS) {
    const value = String(env[key] ?? '').trim();
    if (!value) return null;
    picked[key] = value;
  }
  return picked;
}

/** Every .map under a directory listing (paths relative to it, '/'-separated), from readdir(..., {recursive}) output. */
export function listMaps(relativePaths) {
  return relativePaths.filter((p) => p.endsWith('.map')).map((p) => p.split(path.sep).join('/')).sort();
}


/** The inject command: every built JS file except the content-named ones under /_astro/ and the bundler's 150-byte helper, which an id would double for nothing to trace. */
export function injectArgs(dist) {
  return ['sourcemap', 'inject', '--directory', dist, '--exclude', '**/_astro/**', '--exclude', '**/rolldown-runtime.js'];
}

const LABEL = /\/\/# chunkId=|_posthogChunkIds/;

/** The content-named code files (`_astro/*.js`, `.mjs`) that carry a chunk id label, from `{ path, text }` entries. Pure. */
export function labelledContentNamed(files) {
  return files.filter(({ path: file, text }) => /^_astro\/[^/]+\.m?js$/.test(file) && LABEL.test(text)).map(({ path: file }) => file);
}

/** The CLI's whole environment: PATH, a throwaway HOME, and the given settings; nothing else from the build. */
export function cliEnv(parent, settings, home) {
  return { PATH: String(parent.PATH ?? ''), HOME: home, ...settings };
}

function runCli(bin, args, env) {
  // cwd outside any git repo and a bare environment: inside a repo, or with a CI's commit variables
  // (VERCEL_GIT_*, GITHUB_*) in sight, the CLI could derive a release, write its id into every file and change
  // their bytes on every deploy. Only PATH (for node) and the CLI's own settings go through.
  const cwd = mkdtempSync(path.join(tmpdir(), 'posthog-cli-'));
  try {
    return spawnSync(bin, args, { cwd, env: cliEnv(process.env, env, cwd), encoding: 'utf8' });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

function main() {
  const dist = path.join(root, 'dist');
  const bin = path.join(root, 'node_modules', '.bin', 'posthog-cli');
  const inject = runCli(bin, injectArgs(dist), INJECT_ENV);
  if (inject.status !== 0) {
    console.error(inject.stdout, inject.stderr);
    throw new Error('uploadErrorSymbols: chunk id injection failed; it changes served bytes, so the build stops');
  }
  const astro = path.join(dist, '_astro');
  const codeFiles = readdirSync(astro).filter((name) => /\.m?js$/.test(name)).map((name) => ({ path: `_astro/${name}`, text: readFileSync(path.join(astro, name), 'utf8') }));
  const labelled = labelledContentNamed(codeFiles);
  if (labelled.length) {
    throw new Error(`uploadErrorSymbols: a content-named file changed after the build named it, so the build stops: ${labelled.join(', ')}`);
  }
  const real = uploadEnv(process.env);
  if (!real) {
    console.log('uploadErrorSymbols: chunk ids injected; no PostHog credentials in this environment, nothing uploaded');
  } else {
    const up = runCli(bin, ['sourcemap', 'upload', '--directory', dist], real);
    const out = `${up.stdout ?? ''}${up.stderr ?? ''}`.trim();
    if (up.status === 0) console.log(`uploadErrorSymbols: ${out.split('\n').filter(Boolean).pop() ?? 'uploaded'}`);
    else console.warn(`\n!!! uploadErrorSymbols: SOURCE MAP UPLOAD FAILED (build continues, new errors will not resolve) !!!\n${out}\n`);
  }
  const maps = listMaps(readdirSync(dist, { recursive: true }));
  for (const map of maps) rmSync(path.join(dist, map));
  console.log(`uploadErrorSymbols: removed ${maps.length} source maps from dist`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
