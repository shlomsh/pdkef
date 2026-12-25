import { useEffect, useState } from 'preact/hooks';
import type { PlanEntry } from '#lib/pages/pagePlan.ts';
import { loweredTallImageDpi, type ImageLayout, type LoweredTallImage } from '../lib/toImageOutput.ts';
import { readPageSizes } from '../lib/toImage.js';

interface ReadSizes { file: File; sizes: { width: number; height: number }[] }

/**
 * The DPI one tall image comes out at when the pages are too tall for the quality asked (PDK-253), or null.
 * Known before anything is built, since a long document is only built at the tap. The page sizes are read
 * once per file, and only when One tall image is chosen.
 */
export function useLoweredTallImage({ file, plan, scale, layout }: { file: File | null; plan: PlanEntry[]; scale: number; layout: ImageLayout }): LoweredTallImage | null {
  const [read, setRead] = useState<ReadSizes | null>(null);
  const wanted = layout === 'concatenated' && file !== null;
  const known = read !== null && read.file === file;

  useEffect(() => {
    if (!wanted || known || !file) return undefined;
    let current = true;
    const readSizes = async () => {
      try {
        const sizes = await readPageSizes(file);
        if (current) setRead({ file, sizes });
      } catch {
        // expected: a file that cannot be read fails its build too, which says so and reports it
      }
    };
    void readSizes(); // reason: it catches its own failure
    return () => { current = false; };
  }, [wanted, known, file]);

  return wanted && known ? loweredTallImageDpi(plan, read.sizes, scale) : null;
}
