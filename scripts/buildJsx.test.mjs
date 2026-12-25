import { preact } from '@preact/preset-vite';
import { describe, expect, it } from 'vitest';
import { buildJsx } from './buildJsx.mjs';

describe('buildJsx', () => {
  it('takes the Babel pass out of the installed preset, and is fine when it is already gone', () => {
    const plugins = preact({ babel: {} }).flat();
    const babel = plugins.find((plugin) => plugin.name === 'vite:preact-jsx');
    expect(babel.transform).toBeTypeOf('function');
    buildJsx.configResolved({ plugins });
    expect(babel.transform).toBeUndefined();
    expect(() => buildJsx.configResolved({ plugins })).not.toThrow();
  });
});
