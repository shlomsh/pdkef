import { describe, expect, it } from 'vitest';
import { MAX_FEEDBACK_FACTS, MAX_FEEDBACK_STEPS, MAX_FEEDBACK_WORDS, parseFeedbackEvent } from './feedbackSchema.ts';

const sent = { kind: 'idea', tool: 'redact', moment: 'leaving', words: 'A bigger brush', facts: { engine: 'webkit', file_total: 'under_10mb' }, steps: ['3s add_files', '9s DrawFailed@export x2'] };
const parse = (change: object = {}) => parseFeedbackEvent({ name: 'feedback', properties: { ...sent, ...change } });

describe('parseFeedbackEvent (PDK-299)', () => {
  it('accepts what the form sends, the words trimmed', () => {
    expect(parse({ words: '  A bigger brush\n' })).toEqual({ name: 'feedback', properties: sent });
  });

  it('lets only a problem come without words', () => {
    expect(parse({ kind: 'problem', words: ' ' })?.properties).not.toHaveProperty('words');
    expect(parse({ kind: 'idea', words: ' ' })).toBeNull();
    expect(parse({ kind: 'thought', words: undefined })).toBeNull();
  });

  it('takes a message from the feedback page, with or without a tool, always with words', () => {
    expect(parse({ moment: 'page', tool: 'site' })?.properties).toMatchObject({ moment: 'page', tool: 'site' });
    expect(parse({ moment: 'page', kind: 'problem' })?.properties.tool).toBe('redact');
    expect(parse({ moment: 'page', kind: 'problem', words: ' ' })).toBeNull();
  });

  it.each([
    ['a file name with a space', { facts: { file: 'my contract.pdf' } }],
    ['a fact that is not text', { facts: { file: { name: 'x' } } }],
    ['a fact name off the pattern', { facts: { 'File Name': 'x' } }],
    ['too many facts', { facts: Object.fromEntries(Array.from({ length: MAX_FEEDBACK_FACTS + 1 }, (_, i) => [`f${i}`, 'x'])) }],
    ['a sentence as a step', { steps: ['3s opened my contract'] }],
    ['too many steps', { steps: Array(MAX_FEEDBACK_STEPS + 1).fill('3s undo') }],
    ['an unknown tool', { tool: 'fax' }],
    ['an unknown moment', { moment: 'later' }],
    ['an extra key', { email: 'a@b.c' }],
    ['words past the limit', { words: 'a'.repeat(MAX_FEEDBACK_WORDS + 1) }],
    ['a message past the endpoint limit', { words: '\u0001'.repeat(MAX_FEEDBACK_WORDS) }],
  ])('refuses %s', (_, change) => {
    expect(parse(change)).toBeNull();
  });
});
