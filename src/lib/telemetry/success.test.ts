// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { markAsked } from './ratingReport.ts';
import { everSucceeded, noteSuccess } from './success.ts';

describe('whether this person ever got a file (PDK-299)', () => {
  beforeEach(() => localStorage.clear());

  it.each(['download', 'share', 'save_to_drive'] as const)('remembers a %s', (how) => {
    expect(everSucceeded()).toBe(false);
    noteSuccess(how);
    expect(everSucceeded()).toBe(true);
  });

  it('is not set by making a file or by any other step', () => {
    noteSuccess('export');
    noteSuccess('undo');
    expect(everSucceeded()).toBe(false);
  });

  it('knows someone who was asked for a rating before the flag existed', () => {
    markAsked(localStorage, Date.now());
    expect(everSucceeded()).toBe(true);
  });
});
