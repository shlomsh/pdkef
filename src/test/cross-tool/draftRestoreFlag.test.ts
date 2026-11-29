// oxlint-disable landmines/colocated-tests -- the subject is every tool folder's restore code against the registry; a lib test may not import tools (module-boundaries rule 6)
import { describe, expect, it } from 'vitest';
import { TOOL_PAGES, type ToolPage } from '#lib/app/toolIds.ts';

const PAGES: readonly ToolPage[] = TOOL_PAGES;

// Every tool's own source, as text (test files excluded): which folders run a draft restore.
const sources = import.meta.glob(['/src/tools/*/**/*.{ts,tsx,js}', '!**/*.test.*', '!**/e2e/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
// The hooks that restore a tool's current file and clear `html[data-draft-hint]` when they settle.
const RESTORES = /\buse(DraftRestore|DraftPersistence|EditorDraftPersistence|EditorFileSession|MergeDraft|ScanDraft)\b/;

function folderRestores(folder: string): boolean {
  return Object.entries(sources).some(([path, text]) => path.startsWith(`/src/tools/${folder}/`) && RESTORES.test(text));
}

// The head script hides a page's empty state while a restore runs; a page whose island never
// restores would stay blank (2026-11-29 outage, PDF to Image). The flag must match the code.
describe('restoresDraft in the tool registry', () => {
  it.each(PAGES.filter((page) => !page.variantOf).map((page) => [page.slug, page] as const))('%s', (_slug, page) => {
    expect(Boolean(page.restoresDraft)).toBe(folderRestores(page.folder));
  });

  it('a landing-page variant never sets the hint: its pointer key is the parent island, not its slug', () => {
    expect(PAGES.filter((page) => page.variantOf && page.restoresDraft)).toEqual([]);
  });
});
