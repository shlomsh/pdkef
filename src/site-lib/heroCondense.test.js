import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const hero = readFileSync('src/components/ToolHero.astro', 'utf8');

// A source pin: no vitest environment renders .astro CSS. e2e/tool-layout.spec.js measures the result.
it('one fold serves every tool, from first paint when a restore or hand-off is pending', () => {
  const folds = hero.match(/:global\(html:is\(:has\(\.tool-stage .*?(?= \.tool-hero)/g) ?? [];
  expect(folds.length).toBeGreaterThan(5);
  expect(new Set(folds).size).toBe(1);
  for (const marker of ['data-tool-loaded', 'data-tool-shell', 'data-handoff-pending', 'data-merge-restore', 'data-editor-restore']) {
    expect(folds[0]).toContain(`[${marker}]`);
  }
  // A draft hint can be stale on the editors, so there it needs data-editor-restore too.
  expect(folds[0]).toContain('[data-draft-hint]:not(:has([data-hero-editor]))');
});
