/**
 * WebMCP: lets an in-browser agent (`document.modelContext`) discover the
 * tools and open the right one for a person. The tools only list and navigate:
 * the PDF itself is chosen on the person's device inside the tool page, so no
 * file byte, and no file name, ever passes through an agent. That is the
 * product's privacy contract, and the reason there is no "merge these bytes"
 * tool here.
 *
 * The tool list is one built file, `/webmcp-tools.json`
 * (`src/pages/webmcp-tools.json.ts`), read only in a browser that has the API.
 * It is never written into a page: one changed description would then make
 * every returning visitor download every page again (PDK-44).
 */

interface WebMcpEntry {
  slug: string;
  name: string;
  description: string;
  url: string;
}

interface ToolResult {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
}

interface ModelContextTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean };
  execute: (args: Record<string, unknown>) => Promise<ToolResult>;
}

interface ModelContextLike {
  registerTool?: (tool: ModelContextTool) => unknown;
}

const text = (value: string, isError = false): ToolResult => ({
  content: [{ type: 'text', text: value }],
  ...(isError ? { isError: true } : {}),
});

/** @testSeam */
export function parseEntries(parsed: unknown): WebMcpEntry[] {
  return Array.isArray(parsed)
    ? parsed.filter((e): e is WebMcpEntry => !!e && typeof e.slug === 'string' && typeof e.url === 'string')
    : [];
}

async function readToolList(): Promise<unknown> {
  const response = await fetch('/webmcp-tools.json');
  return response.ok ? response.json() : [];
}

/**
 * Both registrations are written out, with their literals, on the object read
 * from `document`: an agent-readiness scanner reads the built bundle without
 * running it, and credits no tool registered through a list or a parameter.
 */
export async function startWebMcp(navigate = (url: string) => location.assign(url), readList = readToolList): Promise<void> {
  // `document` is where the draft and Chrome 150+ put it; `navigator` is the older alias.
  const modelContext =
    (document as Document & { modelContext?: ModelContextLike }).modelContext
    ?? (navigator as Navigator & { modelContext?: ModelContextLike }).modelContext;
  if (!modelContext?.registerTool) return;

  // The list holds root-relative paths so a preview or LAN build opens
  // itself, not production.
  // expected: offline or a malformed file means no tools to offer
  const entries = parseEntries(await readList().catch(() => []))
    .map((e) => ({ ...e, url: new URL(e.url, location.origin).href }));
  if (entries.length === 0) return;
  const slugs = entries.map((e) => e.slug);

  try {
    await Promise.all([
      modelContext.registerTool({
        name: 'list_pdf_tools',
        description:
          'List the PDF and image tools PDkef offers (sign and fill, merge, split, edit pages, compress, redact, convert, unlock). Everything runs on the person\'s device and files are never uploaded.',
        inputSchema: { type: 'object', properties: {} },
        annotations: { readOnlyHint: true },
        execute: async () =>
          text(entries.map((e) => `${e.slug}: ${e.name} - ${e.description} (${e.url})`).join('\n')),
      }),
      modelContext.registerTool({
        name: 'open_pdf_tool',
        description:
          'Open one PDkef tool for the person. The page asks them to choose or drop their own file, so the document stays on their device and never passes through you.',
        inputSchema: {
          type: 'object',
          properties: { tool: { type: 'string', enum: slugs, description: 'Tool slug from list_pdf_tools.' } },
          required: ['tool'],
        },
        execute: async (args) => {
          const entry = entries.find((e) => e.slug === args.tool);
          if (!entry) return text(`Unknown tool. Choose one of: ${slugs.join(', ')}.`, true);
          // Navigate after the result is handed back; the page is replaced.
          setTimeout(() => navigate(entry.url), 50);
          return text(`Opening ${entry.name}. The person picks their file there; it is not uploaded.`);
        },
      }),
    ]);
  } catch {
    // expected: an agent host that refuses a registration (thrown or rejected) must not break the page
  }
}
