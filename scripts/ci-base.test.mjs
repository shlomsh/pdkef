import { describe, expect, it } from 'vitest';
import { pickLastGreenBase, resolveLastGreenBase } from './ci-base.mjs';

/* scripts/ci-base.mjs (ARCH-136) picks the CI diff base: the newest green
   push/schedule run whose sha is an ancestor of HEAD. Pure, injected inputs. */

const run = (head_sha, conclusion = 'success', event = 'push') => ({ head_sha, conclusion, event });
const yes = () => true;

describe('pickLastGreenBase', () => {
  it('picks the newest green ancestor', () => {
    expect(pickLastGreenBase({ runs: [run('aaa'), run('bbb')], head: 'hhh', isAncestor: yes })).toBe('aaa');
  });
  it('skips failure and cancelled runs', () => {
    const runs = [run('aaa', 'failure'), run('bbb', 'cancelled'), run('ccc')];
    expect(pickLastGreenBase({ runs, head: 'hhh', isAncestor: yes })).toBe('ccc');
  });
  it('skips shas that are not ancestors of head', () => {
    const runs = [run('gone'), run('bbb')];
    expect(pickLastGreenBase({ runs, head: 'hhh', isAncestor: (s) => s !== 'gone' })).toBe('bbb');
  });
  it('skips head itself', () => {
    expect(pickLastGreenBase({ runs: [run('hhh'), run('bbb')], head: 'hhh', isAncestor: yes })).toBe('bbb');
  });
  it('skips workflow_dispatch and pull_request events, keeps schedule', () => {
    const runs = [run('aaa', 'success', 'workflow_dispatch'), run('bbb', 'success', 'pull_request'), run('ccc', 'success', 'schedule')];
    expect(pickLastGreenBase({ runs, head: 'hhh', isAncestor: yes })).toBe('ccc');
  });
  it('treats a throwing isAncestor as false', () => {
    const isAncestor = (s) => {
      if (s === 'aaa') throw new Error('unknown sha');
      return true;
    };
    expect(pickLastGreenBase({ runs: [run('aaa'), run('bbb')], head: 'hhh', isAncestor })).toBe('bbb');
  });
  it('returns null for an empty list or no match', () => {
    expect(pickLastGreenBase({ runs: [], head: 'hhh', isAncestor: yes })).toBeNull();
    expect(pickLastGreenBase({ runs: [run('aaa')], head: 'hhh', isAncestor: () => false })).toBeNull();
  });
});

describe('resolveLastGreenBase', () => {
  it('returns the picked base', () => {
    expect(resolveLastGreenBase({ head: 'hhh', fetchRuns: () => [run('aaa')], isAncestor: yes })).toBe('aaa');
  });
  it('returns null when fetchRuns throws', () => {
    const fetchRuns = () => {
      throw new Error('gh failed');
    };
    expect(resolveLastGreenBase({ head: 'hhh', fetchRuns, isAncestor: yes })).toBeNull();
  });
});
