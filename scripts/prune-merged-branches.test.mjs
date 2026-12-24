import { describe, expect, it } from 'vitest';
import { keepReason } from './prune-merged-branches.mjs';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const old = '2026-12-23T11:59:00Z';
const branch = (over) => ({ name: 'claude/x', merged: true, lastPush: old, ...over });

describe('prune-merged-branches', () => {
  it('lets a merged claude/ branch go after 24 quiet hours', () => {
    expect(keepReason(branch(), NOW)).toBeNull();
  });

  it.each([
    ['unmerged work', { merged: false }, /main does not/],
    ['a push in the last 24 hours', { lastPush: '2026-12-23T12:01:00Z' }, /24 hours/],
    ['an unknown push time', { lastPush: null }, /unknown/],
    ['main', { name: 'main' }, /not a claude/],
    ['a branch a person named', { name: 'feature/claude/x' }, /not a claude/],
  ])('keeps %s', (_, over, reason) => {
    expect(keepReason(branch(over), NOW)).toMatch(reason);
  });
});
