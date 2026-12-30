import { describe, expect, it } from 'vitest';
import { parseWordsEvent } from './wordsSchema.ts';

const event = (properties: object, more = {}) => ({ name: 'tool_words', properties, ...more });

describe('parseWordsEvent', () => {
  it('takes a tool and trimmed words, in any script', () => {
    expect(parseWordsEvent(event({ tool: 'redact', words: '  too slow ' }))).toEqual(event({ tool: 'redact', words: 'too slow' }));
    expect(parseWordsEvent(event({ tool: 'redact', words: 'לא הצלחתי להזיז' }))).not.toBeNull();
  });

  it.each([
    ['an id beside them', event({ tool: 'redact', words: 'too slow', document: 'd' })],
    ['anything beside the properties', event({ tool: 'redact', words: 'too slow' }, { browser: 'b' })],
    ['an unknown tool', event({ tool: 'nope', words: 'too slow' })],
    ['what is not words', event({ tool: 'redact', words: 'asdf' })],
    ['more than 500 characters', event({ tool: 'redact', words: 'too slow '.repeat(60) })],
    ['nothing', null],
  ])('refuses %s', (_what, value) => {
    expect(parseWordsEvent(value)).toBeNull();
  });
});
