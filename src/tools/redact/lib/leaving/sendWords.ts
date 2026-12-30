import { sendBeacon } from '#lib/telemetry/errorReport.ts';
import { parseWordsEvent } from '#lib/telemetry/wordsSchema.ts';

/** Hands the person's words to `/api/report`, alone. `unclear`: they do not read as words; `failed`: not sent, as when offline. */
export function sendWords(words: string): 'sent' | 'unclear' | 'failed' {
  const event = parseWordsEvent({ name: 'tool_words', properties: { tool: 'redact', words } });
  if (!event) return 'unclear';
  return sendBeacon(event) ? 'sent' : 'failed';
}
