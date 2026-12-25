import { describe, expect, it } from 'vitest';
import { onReportedError } from '#lib/telemetry/errorReport.ts';
import { createCheckGate } from './checkGate.ts';

describe('createCheckGate (PDK-179)', () => {
  it('calls a file unchecked while no check is wired in', async () => {
    const gate = createCheckGate();
    expect(await gate.verify(new Blob(['x']), () => {})).toBe('unchecked');
  });

  it('names a PDF that left with no check attached, and says nothing for a picture', async () => {
    const reported: string[] = [];
    const stop = onReportedError((error) => reported.push((error as Error).name));
    const gate = createCheckGate();
    await gate.verify(new Blob(['p'], { type: 'image/png' }), () => {});
    await gate.verify(new Blob(['x'], { type: 'application/pdf' }), () => {});
    stop();
    expect(reported).toEqual(['RedactCheckNotAttached']);
  });

  it('asks the wired check and passes its progress through', async () => {
    const gate = createCheckGate();
    const seen: number[] = [];
    gate.check = async (_blob, onProgress) => { onProgress(0.5); return { found: ['word'] }; };
    expect(await gate.verify(new Blob(['x']), (f) => seen.push(f))).toEqual({ found: ['word'] });
    expect(seen).toEqual([0.5]);
  });

  it('holds until a decision, and the first decision wins', async () => {
    const gate = createCheckGate();
    const held = gate.hold();
    gate.decide({ kind: 'anyway' });
    gate.decide({ kind: 'stale' });
    expect(await held).toEqual({ kind: 'anyway' });
  });

  it('a decision with nothing held does nothing', () => {
    const gate = createCheckGate();
    expect(() => gate.decide({ kind: 'stale' })).not.toThrow();
  });

  it('a new hold lets the one before it go as stale', async () => {
    const gate = createCheckGate();
    const first = gate.hold();
    const second = gate.hold();
    expect(await first).toEqual({ kind: 'stale' });
    gate.decide({ kind: 'anyway' });
    expect(await second).toEqual({ kind: 'anyway' });
  });
});
