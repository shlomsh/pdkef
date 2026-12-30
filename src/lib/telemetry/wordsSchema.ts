/**
 * A few words a person chose to send from inside a tool, on the wire: `{name: 'tool_words', properties: {tool, words}}` and
 * nothing else, so they are tied to no person, visit or file. Shared by the browser and `api/report.ts`.
 */

// `.js`, not `.ts`: see the note on imports in ratingSchema.ts (`npm run test:function-imports`).
import { TOOL_IDS, type ToolId } from '../app/toolIds.js';
import { isMeaningfulComment, MAX_COMMENT_LENGTH } from './ratingSchema.js';

export interface WordsEvent {
  readonly name: 'tool_words';
  readonly properties: { readonly tool: ToolId; readonly words: string };
}

const hasOnly = (value: unknown, keys: string): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value).sort().join() === keys;

/** Accepts exactly the shape above, the words trimmed, at most as long as a rating's comment and reading as words. */
export function parseWordsEvent(value: unknown): WordsEvent | null {
  if (!hasOnly(value, 'name,properties') || value.name !== 'tool_words' || !hasOnly(value.properties, 'tool,words')) return null;
  const { tool, words } = value.properties;
  if (typeof words !== 'string' || !(TOOL_IDS as readonly unknown[]).includes(tool)) return null;
  const text = words.trim();
  if ([...text].length > MAX_COMMENT_LENGTH || !isMeaningfulComment(text)) return null;
  return { name: 'tool_words', properties: { tool: tool as ToolId, words: text } };
}
