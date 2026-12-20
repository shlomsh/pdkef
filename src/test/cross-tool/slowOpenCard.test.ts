// oxlint-disable landmines/colocated-tests -- the subject is every tool folder that opens a file through the shared session; a lib test may not import tools (module-boundaries rule 6)
import { expect, it } from 'vitest';

const sources = import.meta.glob(['/src/tools/*/**/*.{ts,tsx}', '!**/*.test.*', '!**/e2e/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const foldersWith = (pattern: RegExp) => [...new Set(Object.entries(sources).filter(([, text]) => pattern.test(text)).map(([path]) => path.split('/')[3]))].sort();

// The session never ends a slow open, so a tool without the card would sit there with no word at all (PDK-144).
it('every tool that opens files through the editor session shows the slow-open card', () => {
  const tools = foldersWith(/\buseEditorFileSession</);
  expect(tools).toEqual(expect.arrayContaining(['redact', 'sign']));
  expect(foldersWith(/<SlowOpenCard why=/)).toEqual(tools);
});
