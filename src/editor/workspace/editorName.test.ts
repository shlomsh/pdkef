import { describe, expect, it } from 'vitest';
import { editorName } from './editorName.ts';

describe('editorName', () => {
  it('names each editor from its tool id', () => {
    expect(editorName('sign')).toBe('Sign');
    expect(editorName('redact')).toBe('Redact');
    expect(editorName('highlight')).toBe('Highlight');
  });

  it('reads a localized page path', () => {
    expect(editorName('/he/redact/')).toBe('Redact');
  });

  it('falls back to Editor for anything else', () => {
    expect(editorName('/merge/')).toBe('Editor');
    expect(editorName('')).toBe('Editor');
  });
});
