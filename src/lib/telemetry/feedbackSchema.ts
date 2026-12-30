/**
 * Private feedback on the wire (PDK-299): the one schema shared by the browser that sends it (`feedbackReport.ts`) and
 * `api/report.ts`, which keeps it in a list of its own. Apart from the ratings on purpose: it never changes a star and
 * nothing that builds the site reads it.
 *
 * What travels is what a person wrote, which tool and moment they were in, and technical facts the form shows them
 * before they send. The facts are names, bands and numbers our own code wrote (`pageFacts.ts`, `timeline.ts`), never a
 * file name or a word from a document; the shapes below also turn away anything with a space in it.
 */
// Relative and `.js` because `api/report.ts` loads this file in the deployed function (`npm run test:function-imports`).
import { TOOL_IDS, type ToolId } from '../app/toolIds.js';
import { REPORT_BYTE_LIMIT } from './ratingSchema.js';

export const FEEDBACK_KINDS = ['problem', 'idea', 'thought'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
/** Where it was opened: at an error, from the window shown on the way out, with a tool's own Feedback button, or on the feedback page. */
const FEEDBACK_MOMENTS = ['error', 'leaving', 'button', 'page'] as const;
export type FeedbackMomentName = (typeof FEEDBACK_MOMENTS)[number];

/** The tool it is about, or `site` from the feedback page when the person did not come from a tool. */
export type FeedbackTool = ToolId | 'site';
const FEEDBACK_TOOLS: readonly FeedbackTool[] = [...TOOL_IDS, 'site'];

export const MAX_FEEDBACK_WORDS = 1000;
/** @testSeam */
export const MAX_FEEDBACK_FACTS = 40;
/** @testSeam */
export const MAX_FEEDBACK_STEPS = 40;
const FACT_NAME = /^[a-z][a-z0-9_]{0,23}$/;
const FACT_VALUE = /^[\w.:+-]{1,40}$/;
/** A line of `timeline()`: `4s doc_err x2`. */
const STEP = /^\d{1,6}s [A-Za-z!][\w@!:.-]{0,99}( x\d{1,6})?$/;

export interface FeedbackEvent {
  readonly name: 'feedback';
  readonly properties: {
    readonly kind: FeedbackKind;
    readonly tool: FeedbackTool;
    readonly moment: FeedbackMomentName;
    /** Left out when a person sent a problem without words. */
    readonly words?: string;
    readonly facts: Readonly<Record<string, string>>;
    readonly steps: readonly string[];
  };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v);
const KEYS = new Set(['kind', 'tool', 'moment', 'words', 'facts', 'steps']);

/** Only a problem may come without words, and only from inside a tool: there its facts say something on their own. */
export const canSendFeedback = (kind: FeedbackKind, moment: FeedbackMomentName, words: string): boolean => (kind === 'problem' && moment !== 'page') || words.trim() !== '';

const isFact = ([name, value]: [string, unknown]) => FACT_NAME.test(name) && typeof value === 'string' && FACT_VALUE.test(value);
export const isFeedbackFact = (name: string, value: string): boolean => isFact([name, value]);

export function parseFeedbackEvent(value: unknown): FeedbackEvent | null {
  if (!isObject(value) || value.name !== 'feedback' || Object.keys(value).length !== 2 || !isObject(value.properties)) return null;
  const { kind, tool, moment, words = '', facts, steps } = value.properties;
  if (!Object.keys(value.properties).every((key) => KEYS.has(key))) return null;
  if (!isOneOf(FEEDBACK_KINDS, kind) || !isOneOf(FEEDBACK_TOOLS, tool) || !isOneOf(FEEDBACK_MOMENTS, moment)) return null;
  if (typeof words !== 'string' || words.length > MAX_FEEDBACK_WORDS || !canSendFeedback(kind, moment, words)) return null;
  if (!isObject(facts) || Object.keys(facts).length > MAX_FEEDBACK_FACTS || !Object.entries(facts).every(isFact)) return null;
  if (!Array.isArray(steps) || steps.length > MAX_FEEDBACK_STEPS || !steps.every((s) => typeof s === 'string' && STEP.test(s))) return null;
  const said = words.trim();
  const event: FeedbackEvent = {
    name: 'feedback',
    properties: { kind, tool, moment, ...(said ? { words: said } : {}), facts: facts as Record<string, string>, steps },
  };
  return new TextEncoder().encode(JSON.stringify(event)).length > REPORT_BYTE_LIMIT ? null : event;
}
