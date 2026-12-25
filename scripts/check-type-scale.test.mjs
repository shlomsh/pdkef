import { describe, expect, it } from 'vitest';
import { checkFiles, findSizes } from './check-type-scale.mjs';

describe('findSizes', () => {
  it('flags a length in font-size and in the font shorthand, with its line', () => {
    expect(findSizes('.a {\n  font-size: 0.85rem;\n}\n.b { font: 600 13px/1.2 var(--font-sans); }')).toEqual([
      { line: 2, value: '0.85rem' },
      { line: 4, value: '600 13px/1.2 var(--font-sans)' },
    ]);
  });

  it('flags a length mixed with a token, and a fallback', () => {
    expect(findSizes('.a { font-size: min(var(--type-ui-small), 2cqi); } .b { font-size: var(--x, 13px); }')).toHaveLength(2);
  });

  it('passes the tokens, inherit, comments and other properties', () => {
    expect(findSizes('/* font-size: 9px */ .a { font: inherit; font-size: var(--type-ui); font-weight: 600; } .b { font: 600 var(--type-ui)/1 var(--font-sans); }')).toEqual([]);
  });
});

it('checkFiles honours the allowlist and reports an entry nothing uses', () => {
  const files = { 'src/shell/A.module.css': '.a { font-size: 9px; }' };
  const allowed = { path: 'src/shell/A.module.css', value: '9px', reason: 'x' };
  expect(checkFiles(files, [])).toEqual({ failures: ['src/shell/A.module.css:1 9px'], stale: [] });
  expect(checkFiles(files, [allowed])).toEqual({ failures: [], stale: [] });
  expect(checkFiles({}, [allowed]).stale).toHaveLength(1);
});
