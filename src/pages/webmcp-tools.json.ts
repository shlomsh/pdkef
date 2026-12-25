// The tool list an in-browser agent reads through WebMCP (src/site-lib/webMcp.ts).
import { listedTools } from '../data/tools.js';

export function GET() {
  return Response.json(
    listedTools.map((t) => ({ slug: t.slug, name: t.toolName, description: t.gridDescription, url: t.href })),
  );
}
