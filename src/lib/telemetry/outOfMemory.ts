import { formatFileSize } from '../text/format.js';
import { formatMessage } from '../text/formatMessage.ts';
import { dropCause } from './errorReport.ts';

/** Whether the browser said it ran out of memory, in the error itself or in one it wraps. Some shortages go unrecognised: browsers word them differently. */
export function isOutOfMemory(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return dropCause(error) === 'memory' || isOutOfMemory(error.cause);
}

/** The line that says so, with the file's size as the reason (PDK-163). `template` holds a `{size}`. */
export const outOfMemoryLine = (template: string, bytes: number): string => formatMessage(template, { size: formatFileSize(bytes) });
