// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseEntries, startWebMcp } from './webMcp.ts';

const entries = [
  { slug: 'sign', name: 'Sign & Fill PDF', description: 'Sign a PDF.', url: '/sign/' },
  { slug: 'merge', name: 'Merge PDF', description: 'Combine PDFs.', url: '/merge/' },
];

interface Tool {
  name: string;
  description: string;
  inputSchema: { properties: Record<string, { enum?: string[]; description?: string }>; required?: string[] };
  annotations?: { readOnlyHint?: boolean };
  execute: (args: Record<string, unknown>) => Promise<{ content: { text: string }[]; isError?: boolean }>;
}

/** A browser's side of WebMCP: keeps what a page registers, and refuses a name twice as the draft does. */
class ModelContext {
  tools: Tool[] = [];
  async registerTool(tool: Tool) {
    if (this.tools.some((t) => t.name === tool.name)) throw new Error(`InvalidStateError: ${tool.name}`);
    this.tools.push(tool);
  }
}

function offer(target: Document | Navigator, modelContext: unknown) {
  Object.defineProperty(target, 'modelContext', { value: modelContext, configurable: true });
}

const readList = async (): Promise<unknown> => entries;

async function start() {
  const host = new ModelContext();
  const visited: string[] = [];
  offer(document, host);
  await startWebMcp((url) => visited.push(url), readList);
  const [list, open] = host.tools;
  return { list, open, visited };
}

afterEach(() => {
  offer(document, undefined);
  offer(navigator, undefined);
  vi.useRealTimers();
});

describe('webMcp', () => {
  it('reads the list and survives garbage', () => {
    expect(parseEntries(entries)).toEqual(entries);
    expect(parseEntries({ slug: 'sign' })).toEqual([]);
    expect(parseEntries([null, { slug: 1 }])).toEqual([]);
  });

  it('registers both tools on document.modelContext, the current entry point', async () => {
    const current = new ModelContext();
    const older = new ModelContext();
    offer(document, current);
    offer(navigator, older);
    await startWebMcp(undefined, readList);
    expect(current.tools.map((t) => t.name)).toEqual(['list_pdf_tools', 'open_pdf_tool']);
    expect(older.tools).toEqual([]);
  });

  it('falls back to navigator.modelContext in a browser that has only that', async () => {
    const older = new ModelContext();
    offer(navigator, older);
    await startWebMcp(undefined, readList);
    expect(older.tools).toHaveLength(2);
  });

  it('does not ask for the list in a browser without the API', async () => {
    let reads = 0;
    await startWebMcp(undefined, async () => { reads += 1; return entries; });
    expect(reads).toBe(0);
  });

  it('does nothing without the API, or without tools to offer', async () => {
    await expect(startWebMcp(undefined, readList)).resolves.toBeUndefined();
    offer(document, {});
    await expect(startWebMcp(undefined, readList)).resolves.toBeUndefined();
    const host = new ModelContext();
    offer(document, host);
    await startWebMcp(undefined, async () => []);
    expect(host.tools).toEqual([]);
    await startWebMcp(undefined, async () => { throw new TypeError('Failed to fetch'); });
    expect(host.tools).toEqual([]);
  });

  it('a refused registration never reaches the page, rejected or thrown', async () => {
    const host = new ModelContext();
    offer(document, host);
    await startWebMcp(undefined, readList);
    await expect(startWebMcp(undefined, readList)).resolves.toBeUndefined();
    expect(host.tools).toHaveLength(2);
    offer(document, { registerTool() { throw new Error('NotAllowedError'); } });
    await expect(startWebMcp(undefined, readList)).resolves.toBeUndefined();
  });

  it('lists every tool with its full address, and says it only reads', async () => {
    const { list } = await start();
    const out = await list.execute({});
    expect(out.content[0].text).toContain('merge: Merge PDF');
    expect(out.content[0].text).toContain(`${location.origin}/sign/`);
    expect(list.annotations?.readOnlyHint).toBe(true);
  });

  it('opens a known tool by navigating after the result returns', async () => {
    const { open, visited } = await start();
    vi.useFakeTimers();
    const out = await open.execute({ tool: 'merge' });
    expect(out.isError).toBeUndefined();
    expect(visited).toEqual([]);
    vi.runAllTimers();
    expect(visited).toEqual([`${location.origin}/merge/`]);
  });

  it('rejects an unknown tool without navigating', async () => {
    const { open, visited } = await start();
    vi.useFakeTimers();
    const out = await open.execute({ tool: 'upload' });
    vi.runAllTimers();
    expect(out.isError).toBe(true);
    expect(visited).toEqual([]);
  });

  it('takes no file input anywhere, and describes every parameter', async () => {
    const { list, open } = await start();
    expect(open.inputSchema.properties.tool.enum).toEqual(['sign', 'merge']);
    for (const t of [list, open]) {
      expect(JSON.stringify(t.inputSchema)).not.toMatch(/file|bytes|base64|data/i);
      for (const p of Object.values(t.inputSchema.properties)) expect(p.description).toBeTruthy();
    }
  });
});
