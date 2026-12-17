import { describe, expect, it } from 'vitest';
import { chunkDropFields } from './chunkDropFields.ts';

const U = 'https://pdkef.com';
const err = (message: string, Ctor: ErrorConstructor = TypeError) => Object.assign(new Ctor(message), { stack: '' });

describe('chunkDropFields (PDK-158)', () => {
  it('names the file the error gave, never the URL', () => {
    expect(chunkDropFields(err(`Failed to fetch dynamically imported module: ${U}/_astro/Redact.Bx1.js`), [])).toEqual({ chunk: 'Redact.Bx1.js' });
  });
  it('a SyntaxError with no URL is named from the timing list, served empty', () => {
    const timing = [{ name: `${U}/_astro/Big.Ab1.js`, transferSize: 0, decodedBodySize: 0 }];
    expect(chunkDropFields(err('Unexpected end of script', SyntaxError), timing)).toEqual({ chunk: 'Big.Ab1.js', served: 'empty', via: 'network' });
  });
  it('a fetch failure plus an HTML timing entry says html', () => {
    const timing = [{ name: `${U}/_astro/A.1.js`, responseStatus: 200, contentType: 'text/html', decodedBodySize: 42 }];
    expect(chunkDropFields(err(`Failed to fetch dynamically imported module: ${U}/_astro/A.1.js`), timing)).toMatchObject({ chunk: 'A.1.js', served: 'html' });
  });
  it('nothing named and nothing failed gives no fields', () => {
    expect(chunkDropFields(err('boom'), [])).toEqual({});
  });
});
