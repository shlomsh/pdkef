import { formatFileSize } from '../text/format.js';
import { formatMessage } from '../text/formatMessage.ts';
import { dropCause } from './errorReport.ts';

/** Whether the browser said it ran out of memory: the test that names a report `*OutOfMemory`, so what is shown is what is counted. */
export const isOutOfMemory = (error: unknown): boolean => dropCause(error) === 'memory';

/** The line that says so, with the file's size as the reason (PDK-163). `template` holds a `{size}`. */
export const outOfMemoryLine = (template: string, bytes: number): string => formatMessage(template, { size: formatFileSize(bytes) });
