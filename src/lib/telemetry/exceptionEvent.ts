/**
 * PDK-147: the `$exception` event the analytics host's error tracking groups and resolves to source. It carries the
 * same frames a report does (positions in our own built files), the error's type name, its scrubbed message
 * and cause chain when it has them, and our flat context. Pure: the page's origin and the chunk-id registry come in as arguments.
 */

import type { ErrorReport } from './errorReportSchema.ts';
import type { Diagnosis } from './diagnosedError.ts';

declare global {
  // Set by the chunk-id snippet every built JS file carries: an `Error().stack` string -> chunk id.
  var _posthogChunkIds: Record<string, string> | undefined;
}

const URL_IN_STACK = /https?:\/\/[^/\s]+\/(?:_astro\/|(site|shared)\/)([A-Za-z0-9_.-]{1,120}\.m?js)(?=[:)\s]|$)/;

/** Each registry key's file, normalised like report frames (`site/x.js`, `shared/x.js`, bare chunk name), to its id. Pure. */
export function chunkIdsByFile(registry: Record<string, string> | undefined): Map<string, string> {
  const ids = new Map<string, string>();
  for (const [stack, id] of Object.entries(registry ?? {})) {
    const hit = URL_IN_STACK.exec(stack);
    if (hit) ids.set(`${hit[1] ? `${hit[1]}/` : ''}${hit[2]}`, id);
  }
  return ids;
}

function toFrame(frame: string, origin: string, chunkIds: Map<string, string>) {
  const [file, line, col] = [frame.slice(0, frame.indexOf(':')), ...frame.slice(frame.indexOf(':') + 1).split(':')];
  const filename = /^(?:site|shared)\//.test(file) ? `${origin}/${file}` : `${origin}/_astro/${file}`;
  const chunkId = chunkIds.get(file);
  return {
    platform: 'web:javascript',
    filename,
    abs_path: filename,
    lineno: Number(line),
    colno: Number(col),
    function: '?',
    in_app: true,
    ...(chunkId ? { chunk_id: chunkId } : {}),
  };
}

/** One error under the reported one: its name, scrubbed message and frames, top first. */
export type ExceptionCause = { name: string; message: string; stack: readonly string[] };
type Context = {
  diagnosis?: Diagnosis;
  /** What the page, the device and the files were like (pageFacts.ts), and the chain of events. */
  facts?: Record<string, unknown>;
  causes?: readonly ExceptionCause[];
  /** The reported error's own frames; the report's stack stands in when there are none. */
  own?: readonly string[];
};

/** The tool a page path names, without its language: `/he/merge/` -> `merge`, `/` -> `home`. Pure. */
const toolSlug = (path: string): string => path.split('/').filter(Boolean).pop() ?? 'home';

/**
 * The `$exception` event for an accepted error report. Pure. An error we raised ourselves (`diagnosis`, from
 * a DiagnosedError) is made in a shared helper, so its stack is the same wherever it happens; it is grouped
 * by name, step and tool instead (and by the error it wraps, its `failed_with` fact), one issue per thing that went
 * wrong where, and carries its facts.
 * A library's error keeps error tracking's own grouping, by its stack.
 */
export function toExceptionEvent(
  report: ErrorReport,
  origin: string,
  chunkIds: Map<string, string>,
  { diagnosis, facts, causes = [], own = [] }: Context = {},
): { name: '$exception'; properties: Record<string, unknown> } {
  // Error tracking reads oldest call first, the throwing frame last.
  const trace = (stack: readonly string[]) => ({ type: 'raw', frames: [...stack].reverse().map((frame) => toFrame(frame, origin, chunkIds)) });
  // With frames of its own under it, a wrapped error shows where it was caught and its cause where it was thrown.
  const told = causes.some((cause) => cause.stack.length) && own.length ? own : report.stack;
  const { area, step, tool, installed, sw, age, actions, build, translated, open, diary, message, chain, before } = report;
  return {
    name: '$exception',
    properties: {
      $exception_list: [
        {
          type: report.name,
          value: message ?? report.name,
          mechanism: { handled: area !== 'uncaught', synthetic: false, type: 'generic' },
          stacktrace: trace(told),
        },
        ...causes.map((cause) => ({
          type: cause.name,
          value: cause.message || cause.name,
          mechanism: { handled: area !== 'uncaught', synthetic: false, type: 'chained' },
          ...(cause.stack.length ? { stacktrace: trace(cause.stack) } : {}),
        })),
      ],
      $exception_level: 'error',
      ...(build ? { $exception_release: build } : {}),
      area, step, tool, installed, sw, age, actions,
      ...(build ? { build } : {}),
      ...(translated !== undefined ? { translated } : {}),
      ...(open ? { open } : {}),
      ...(diary ? { diary } : {}),
      ...(chain ? { chain } : {}),
      ...(before ? { before } : {}),
      ...facts,
      ...(diagnosis ? grouping(report, diagnosis) : {}),
    },
  };
}

function grouping(report: ErrorReport, { pillar, what, facts }: Diagnosis): Record<string, unknown> {
  const tool = toolSlug(report.tool);
  return {
    $exception_fingerprint: [report.name, report.step, tool, facts.failed_with].filter(Boolean).join('|'),
    $issue_name: `${report.name} at ${report.step} on ${tool}`,
    $issue_description: what,
    pillar,
    ...(Object.keys(facts).length ? { facts } : {}),
  };
}
