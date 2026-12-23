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

function dataBlock(content = JSON.stringify(entries)) {
  const block = document.createElement('script');
  block.type = 'application/json';
  block.id = 'pdkef-webmcp-tools';
  block.textContent = content;
  document.body.replaceChildren(block);
}

async function start() {
  const host = new ModelContext();
  const visited: string[] = [];
  offer(document, host);
  dataBlock();
  await startWebMcp((url) => visited.push(url));
  const [list, open] = host.tools;
  return { list, open, visited };
}

afterEach(() => {
  offer(document, undefined);
  offer(navigator, undefined);
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('webMcp', () => {
  it('parses the data block and survives garbage', () => {
    expect(parseEntries(JSON.stringify(entries))).toEqual(entries);
    expect(parseEntries('not json')).toEqual([]);
    expect(parseEntries(null)).toEqual([]);
  });

  it('registers both tools on document.modelContext, the current entry point', async () => {
    const current = new ModelContext();
    const older = new ModelContext();
    offer(document, current);
    offer(navigator, older);
    dataBlock();
    await startWebMcp();
    expect(current.tools.map((t) => t.name)).toEqual(['list_pdf_tools', 'open_pdf_tool']);
    expect(older.tools).toEqual([]);
  });

  it('falls back to navigator.modelContext in a browser that has only that', async () => {
    const older = new ModelContext();
    offer(navigator, older);
    dataBlock();
    await startWebMcp();
    expect(older.tools).toHaveLength(2);
  });

  it('does nothing without the API, or without tools to offer', async () => {
    dataBlock();
    await expect(startWebMcp()).resolves.toBeUndefined();
    offer(document, {});
    await expect(startWebMcp()).resolves.toBeUndefined();
    const host = new ModelContext();
    offer(document, host);
    dataBlock('[]');
    await startWebMcp();
    expect(host.tools).toEqual([]);
  });

  it('a refused registration never reaches the page, rejected or thrown', async () => {
    const host = new ModelContext();
    offer(document, host);
    dataBlock();
    await startWebMcp();
    await expect(startWebMcp()).resolves.toBeUndefined();
    expect(host.tools).toHaveLength(2);
    offer(document, { registerTool() { throw new Error('NotAllowedError'); } });
    await expect(startWebMcp()).resolves.toBeUndefined();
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
