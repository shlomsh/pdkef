import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { main } from './errors-read.mjs';

// Runs the real scripts/errors-read.mjs against a local stand-in for the Upstash REST pipeline, so the
// wiring (window vs history, the opening line, the warnings) is proved end to end, not by its parts.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const flat = (obj) => Object.entries(obj ?? {}).flatMap(([k, v]) => [k, String(v)]);

// The pipeline body is 6n commands in a fixed order, one per day in each block: events, usage,
// maintenance total, usageTotal, rejects, rejectsTotal.
function repliesFor(commandCount, days) {
  const n = commandCount / 6;
  const at = (i) => days[i] ?? {};
  const out = [];
  for (let i = 0; i < n; i++) out.push({ result: flat(at(i).events) });
  for (let i = 0; i < n; i++) out.push({ result: flat(at(i).usage) });
  for (let i = 0; i < n; i++) out.push({ result: at(i).maintenanceTotal == null ? null : String(at(i).maintenanceTotal) });
  for (let i = 0; i < n; i++) out.push({ result: at(i).usageTotal == null ? null : String(at(i).usageTotal) });
  for (let i = 0; i < n; i++) out.push({ result: flat(at(i).rejects) });
  for (let i = 0; i < n; i++) out.push({ result: at(i).rejectsTotal == null ? null : String(at(i).rejectsTotal) });
  return out;
}

let server;
afterEach(() => new Promise((resolve) => (server ? server.close(resolve) : resolve())));

async function listen(respond) {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const commands = JSON.parse(body);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(respond(commands.length)));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server.address().port;
}

const envFor = (port) => ({ PATH: process.env.PATH, KV_REST_API_URL: `http://127.0.0.1:${port}`, KV_REST_API_TOKEN: 'test', });

async function readWith(args, respond) {
  const port = await listen(respond);
  const out = [];
  const errs = [];
  const code = await main(args, { cwd: root, env: envFor(port), log: (l) => out.push(String(l)), err: (l) => errs.push(String(l)) });
  return { code, stdout: out.join('\n') + '\n', stderr: errs.join('\n') };
}

// The one real CLI run: proves the entry guard, argv and exit code wiring.
let cli;
beforeAll(async () => {
  const port = await listen((n) => repliesFor(n, []));
  cli = await new Promise((resolve) => {
    execFile(
      process.execPath,
      ['scripts/errors-read.mjs', '--days', '1', '--history', '2'],
      { cwd: root, env: envFor(port), timeout: 30000 },
      (error, stdout) => resolve({ code: error ? error.code : 0, stdout }),
    );
  });
  await new Promise((resolve) => server.close(resolve));
  server = undefined;
});

const NOTE = 'Errors are read in error tracking on the analytics host (since PDK-147); this report covers usage, maintenance and rejects.';

describe('errors-read wiring', () => {
  it('runs as a CLI: exits 0 and leads with the error tracking note', () => {
    expect(cli.code).toBe(0);
    expect(cli.stdout.split('\n')[0]).toBe(NOTE);
  });

  const days = [
    { usage: { 'tool_operation_started|redact': 21, 'tool_operation_failed|redact': 11 }, usageTotal: 32 },
    { usage: { 'tool_operation_started|redact': 40, 'tool_operation_started|merge': 5 }, usageTotal: 45 },
    {},
  ];

  it('counts the window only, while history informs the baseline, and prints no error sections', async () => {
    const { code, stdout } = await readWith(['--days', '1', '--history', '3'], (n) => repliesFor(n, days));
    expect(code).toBe(0);
    expect(stdout.split('\n')[0]).toBe(NOTE);
    expect(stdout).toContain('RISING  redact: failed 11 of 21 started (52%), none failed earlier');
    // The window is one day: yesterday's merge start is history, not a row.
    expect(stdout).not.toContain('merge |');
    expect(stdout).toMatch(/redact \| 0 \| 0 \| 0 \| 21 \| 0 \| 11 \|/);
    for (const gone of ['Needs attention', 'Where things stopped', 'Reports not sent', 'count | area | name | frame']) expect(stdout).not.toContain(gone);
  });

  it('warns when the store answered with errors, instead of reading as an all-clear', async () => {
    const { stdout } = await readWith(['--days', '1', '--history', '2'], (n) => Array.from({ length: n }, () => ({ error: 'ERR boom' })));
    expect(stdout.split('\n')[1]).toMatch(/^WARNING: the store returned errors/);
  });

  it('warns when a window day reached its maintenance cap', async () => {
    const { stdout } = await readWith(['--days', '1', '--history', '2'], (n) => repliesFor(n, [{ maintenanceTotal: 1500 }, {}]));
    expect(stdout).toMatch(/^WARNING: .* reached the daily cap of 1000 maintenance events/m);
  });

  it('prints endpoint rejects, maintenance events and build-stamped failures', async () => {
    const one = [{
      events: { 'sign_form_detection|failure|not_started|chromium-143': 3 },
      rejects: { 'oversize|chromium-143': 2 },
      rejectsTotal: 250,
      usage: { 'tool_operation_started|redact|08e10cf': 4, 'tool_operation_failed|redact|08e10cf': 3, 'tool_operation_failed|redact': 2 },
    }];
    const { stdout } = await readWith(['--days', '1', '--history', '2'], (n) => repliesFor(n, one));
    expect(stdout).toMatch(/^WARNING: .*endpoint rejects/m);
    expect(stdout).toContain('Rejected by the endpoint');
    expect(stdout).toContain('2 | oversize | chromium-143');
    expect(stdout).toContain('3 | sign_form_detection | failure | not_started | chromium-143');
    expect(stdout).toContain('redact: failed 5 (08e10cf 3, unstamped 2)');
    expect(stdout).toMatch(/redact \| 0 \| 0 \| 0 \| 4 \| 0 \| 5 \|/);
  });

  it('prints all six events per tool, then the page-load funnel by lane', async () => {
    const one = [{
      usage: {
        'tool_page_viewed|redact': 9, 'tool_file_accepted|redact': 6, 'tool_first_edit|redact|-|pick': 5, 'tool_operation_started|redact': 9,
        'tool_result_ready|redact': 4, 'tool_operation_failed|redact': 4,
        'pg:tool_page_viewed|redact|-|-|navigate|new': 8, 'once:tool_file_accepted|redact': 1,
        'pg:tool_file_accepted|redact|pick|-|-|-': 3, 'pg:tool_file_accepted|redact|restore|-|-|-': 1, 'pg:tool_result_ready|redact|restore|-|-|-': 1,
      },
    }];
    const { stdout } = await readWith(['--days', '1', '--history', '2'], (n) => repliesFor(n, one));
    expect(stdout).toContain('tool | viewed | accepted | first edit | started | ready | failed | ready/accepted');
    expect(stdout).toContain('redact | 9 | 6 | 5 | 9 | 4 | 4 | 67%');
    expect(stdout).toContain('Funnel (page loads)');
    expect(stdout).toContain('redact | all | 8 | 5 | 0 | 0 | 1 | 0');
    expect(stdout).toContain('redact | unknown | - | 1 | 0 | 0 | 0 | 0');
    expect(stdout).toContain('redact visits: new 8');
    expect(stdout).toContain('redact accepted by source: pick 3, restore 1, unknown 1');
  });

  it('says none when nothing was rejected', async () => {
    const { stdout } = await readWith(['--days', '2', '--history', '3'], (n) => repliesFor(n, []));
    expect(stdout).toContain('(none in the last 2 days)');
  });

  it('a short reply array does not crash the reader', async () => {
    const { code, stdout } = await readWith(['--days', '1', '--history', '3'], () => []);
    expect(code).toBe(0);
    expect(stdout).toContain('Rejected by the endpoint');
  });
});
