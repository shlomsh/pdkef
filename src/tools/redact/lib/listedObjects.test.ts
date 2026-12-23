import { expect, it } from 'vitest';
import { boxAroundLine, buildPdf } from '../../../test/support/redactCheckPdfs.test-helper.ts';
import './deleteObjects.js';
import { listedObjects } from './listedObjects.ts';

it('reads a file once for everyone who asks, and again only after a read that failed', async () => {
  const bytes = (await buildPdf([{ lines: ['One'], pictures: [{ ...boxAroundLine(1), which: 0 }] }])).buffer as ArrayBuffer;
  const file = new File([bytes], 'a.pdf');
  const first = listedObjects(file, bytes);
  expect(listedObjects(file, bytes)).toBe(first);
  expect((await first).map(({ kind }) => kind)).toEqual(['image', 'text']);

  const broken = new File(['x'], 'b.pdf');
  const failed = listedObjects(broken, new ArrayBuffer(4));
  await expect(failed).rejects.toThrow();
  expect(listedObjects(broken, bytes)).not.toBe(failed);
});
