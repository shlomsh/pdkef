import { formatFileSize } from '../text/format.js';
import { formatMessage } from '../text/formatMessage.ts';
import { dropCause } from './errorReport.ts';

/** Whether the browser said it ran out of memory: the test that names a report `*OutOfMemory`, so what is shown is what is counted. */
export const isOutOfMemory = (error: unknown): boolean => dropCause(error) === 'memory';

/**
 * What a person is told when memory runs out (PDK-163). It gives the facts, the size of their work and of the device's
 * memory, and leaves the conclusion to them: never "use fewer files" or "use another device" (Shlomi, 2026-12-30).
 */
export interface OutOfMemoryWords {
  /** One file; holds a `{size}`. */
  file: string;
  /** Several files merged together; holds a `{size}`. */
  files: string;
  /** The device's memory where the browser says how much there is; holds a `{gb}`. */
  memory: string;
  memoryUnknown: string;
}

export const englishOutOfMemory: OutOfMemoryWords = {
  file: 'This device ran out of memory. Your file is {size}, and working on it takes several times that.',
  files: 'This device ran out of memory. Your files are {size} together, and merging them takes more memory than that.',
  memory: 'The device has about {gb} GB of memory, shared by everything open on it. Closing other tabs and apps frees some of it.',
  memoryUnknown: "The device's memory is shared by everything open on it. Closing other tabs and apps frees some of it.",
};

/** From here up the browser may be rounding down a larger number, so it is not repeated. Safari and Firefox give none. */
const MOST_CERTAIN_GB = 8;

const browserMemoryGb = () => (globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory;

/** The words for a shortage while working on `bytes`, in one file or, with `several`, in all of them together. */
export function outOfMemoryLine(words: OutOfMemoryWords, bytes: number, { several = false, memoryGb = browserMemoryGb() }: { several?: boolean; memoryGb?: number } = {}): string {
  const work = formatMessage(several ? words.files : words.file, { size: formatFileSize(bytes) });
  const known = memoryGb && memoryGb < MOST_CERTAIN_GB;
  return `${work} ${known ? formatMessage(words.memory, { gb: memoryGb }) : words.memoryUnknown}`;
}
