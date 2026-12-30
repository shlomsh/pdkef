import { describe, expect, it } from 'vitest';
import { uniqueId, seedUniqueId } from './ids.ts';

// Moved from sign.js's own test file (ARCH-01): these two only ever
// tested ID bookkeeping, not anything PDF-specific.
describe('uniqueId', () => {
  it('should generate sequential string IDs', () => {
    seedUniqueId([]); // reset max
    const id1 = uniqueId();
    const id2 = uniqueId();
    expect(id1).toMatch(/^el-\d+$/);
    expect(id2).toMatch(/^el-\d+$/);
    expect(id1).not.toBe(id2);
  });

  it('should respect seedUniqueId to prevent collisions', () => {
    seedUniqueId([{ id: 'el-10' }, { id: 'el-5' }]);
    const newId = uniqueId();
    expect(newId).toBe('el-11');
    const nextId = uniqueId();
    expect(nextId).toBe('el-12');
  });

  it('passes an id in any field, and no number too long to count on from', () => {
    seedUniqueId([null, { id: 'el-20', repeatGroupId: 'el-31', text: 'not el-900', comment: 'el-9007199254740992', left: 4 }]);
    expect(uniqueId()).toBe('el-32');
  });
});
