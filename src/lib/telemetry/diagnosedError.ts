/**
 * An error we raise ourselves (a time limit, a stall, a stale code file, a blocked store): a specific name,
 * one sentence saying what happened, and the technical facts that explain it, so a report points at the
 * cause instead of repeating a fixed sentence. Facts are numbers, booleans and short code-shaped strings
 * (limits, elapsed times, counts, byte lengths, hashes, build ids, step names), never document content,
 * a file name a person chose, or anything a person typed: `cleanFacts` drops whatever does not look like that.
 * They ride in the message, which every reader sees first, and as structured `facts` on the exception
 * event, which is what a query filters on and what groups an issue (exceptionEvent.ts).
 */

type Fact = string | number | boolean;
export type Facts = Record<string, Fact>;

const KEY = /^[a-z][a-z0-9_]{0,31}$/;
const TEXT = /^[\w.:+-]{1,64}$/;
const MAX_FACTS = 12;

/** The facts safe to send, in their given order: snake_case keys, finite numbers, booleans, code-shaped strings. Pure. */
function cleanFacts(facts: unknown): Facts {
  const clean: Facts = {};
  if (!facts || typeof facts !== 'object') return clean;
  for (const [key, value] of Object.entries(facts)) {
    if (Object.keys(clean).length === MAX_FACTS) break;
    if (!KEY.test(key)) continue;
    if ((typeof value === 'number' && Number.isFinite(value)) || typeof value === 'boolean' || (typeof value === 'string' && TEXT.test(value))) {
      clean[key] = value;
    }
  }
  return clean;
}

const withFacts = (what: string, facts: Facts): string => {
  const text = Object.entries(facts).map(([key, value]) => `${key}=${value}`).join(' ');
  return text ? `${what}: ${text}` : what;
};

export class DiagnosedError extends Error {
  readonly what: string;
  facts: Facts;

  constructor(name: string, what: string, facts: Facts = {}, options?: ErrorOptions) {
    const clean = cleanFacts(facts);
    super(withFacts(what, clean), options);
    this.name = name;
    this.what = what;
    this.facts = clean;
  }

  /** Facts learnt after the error was made (it is often made early, so its stack names the caller). */
  add(facts: Facts): this {
    this.facts = cleanFacts({ ...this.facts, ...facts });
    this.message = withFacts(this.what, this.facts);
    return this;
  }
}

/** The sentence and facts a DiagnosedError carries; undefined for any other value. Pure. */
export function diagnosisOf(error: unknown): { what: string; facts: Facts } | undefined {
  return error instanceof DiagnosedError ? { what: error.what, facts: error.facts } : undefined;
}
