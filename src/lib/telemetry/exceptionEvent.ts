/**
 * PDK-147: the `$exception` event PostHog error tracking groups and resolves to source. It carries the
 * same frames a report does (positions in our own built files), the error's type name, its scrubbed message
 * and cause chain when it has them, and our flat context. Pure: the page's origin and the chunk-id registry come in as arguments.
 */

import type { ErrorReport } from './errorReportSchema.ts';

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

/** The `$exception` event for an accepted error report. Pure. */
export function toExceptionEvent(
  report: ErrorReport,
  origin: string,
  chunkIds: Map<string, string>,
): { name: '$exception'; properties: Record<string, unknown> } {
  // PostHog reads oldest call first, the throwing frame last.
  const frames = [...report.stack].reverse().map((frame) => toFrame(frame, origin, chunkIds));
  const { area, step, tool, installed, sw, age, actions, build, translated, open, diary, message, chain } = report;
  return {
    name: '$exception',
    properties: {
      $exception_list: [
        {
          type: report.name,
          value: message ?? report.name,
          mechanism: { handled: area !== 'uncaught', synthetic: false, type: 'generic' },
          stacktrace: { type: 'raw', frames },
        },
      ],
      $exception_level: 'error',
      ...(build ? { $exception_release: build } : {}),
      area, step, tool, installed, sw, age, actions,
      ...(build ? { build } : {}),
      ...(translated !== undefined ? { translated } : {}),
      ...(open ? { open } : {}),
      ...(diary ? { diary } : {}),
      ...(chain ? { chain } : {}),
    },
  };
}
