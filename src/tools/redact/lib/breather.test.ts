import { describe, expect, it } from 'vitest';
import { createBreather } from './breather.ts';

describe('createBreather', () => {
  it('lets other work in only once enough time has passed, then counts again', async () => {
    let clock = 0;
    let others = 0;
    const breathe = createBreather(() => clock);
    const step = async () => {
      const other = new Promise<void>((resolve) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { others += 1; port1.close(); resolve(); }; port2.postMessage(null); });
      await breathe();
      const seen = others;
      await other;
      return seen;
    };
    clock = 50;
    expect(await step()).toBe(0);
    clock = 90;
    expect(await step()).toBe(2);
    clock = 120;
    expect(await step()).toBe(2);
  });
});
