import { describe, expect, it } from 'vitest';
import { parseMaintenanceEvent } from './maintenanceEventSchema.ts';
import { pdfPageTreeFailed, pdfPageTreeRepaired } from './pageTreeEvents.ts';

describe('page tree events', () => {
  it('repaired always has one root and survives the parser unchanged', () => {
    const event = pdfPageTreeRepaired('pages_ref_missing');
    expect(event.properties).toEqual({ outcome: 'repaired', shape: 'pages_ref_missing', roots: 'one' });
    expect(parseMaintenanceEvent(event)).toEqual(event);
    expect(Object.isFrozen(event)).toBe(true);
  });
  it('failed carries the roots and survives the parser unchanged', () => {
    const event = pdfPageTreeFailed('no_pages_key', 'several');
    expect(event.properties).toEqual({ outcome: 'failed', shape: 'no_pages_key', roots: 'several' });
    expect(parseMaintenanceEvent(event)).toEqual(event);
  });
  it('names the tool it ran in, when it has one (DEBT-55)', () => {
    const repaired = pdfPageTreeRepaired('no_pages_key', 'redact');
    expect(repaired.properties).toEqual({ outcome: 'repaired', shape: 'no_pages_key', roots: 'one', tool: 'redact' });
    expect(parseMaintenanceEvent(repaired)).toEqual(repaired);
    expect(pdfPageTreeFailed('no_pages_key', 'none', 'compress').properties).toMatchObject({ tool: 'compress' });
    expect(pdfPageTreeRepaired('no_pages_key', undefined).properties).not.toHaveProperty('tool');
  });
});
