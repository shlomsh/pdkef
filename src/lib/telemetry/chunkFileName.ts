// Which of our own code files failed to load (PDK-158), read from the error on the device so only a
// bare file name travels, never a URL. Pure.

const MAX_DEPTH = 8;
// An http(s) URL not wrapped in another scheme (`blob:https://...` is not ours), ending at whitespace, a quote or a bracket.
const URL_IN_TEXT = /(?<![\w:])https?:\/\/[^\s"'()<>]+/g;
// The path's only shape we name: one of our build folders, then a script file. Same folders as errorIdentity's FRAME_LINE.
const OUR_PATH = /^\/(?:_astro|site|shared)\/([A-Za-z0-9_.-]{1,120}\.m?js)$/;

/** The bare file name when `url` is one of our script URLs (query and hash ignored); undefined for anything else. */
export function ourScriptName(url: string): string | undefined {
  const path = /^https?:\/\/[^/?#\s]+(\/[^?#\s]*)/.exec(url)?.[1]?.replace(/(?::\d+){1,2}$/, '');
  return (path && OUR_PATH.exec(path)?.[1]) || undefined;
}

function fromText(text: string): string | undefined {
  for (const [url] of text.matchAll(URL_IN_TEXT)) {
    const name = ourScriptName(url);
    if (name) return name;
  }
  return undefined;
}

/** The basename of the first of our script URLs (`/_astro/`, `/site/`, `/shared/`) in the error, its message or stack, then its `cause` chain; undefined when there is none. */
export function chunkFileName(error: unknown): string | undefined {
  const seen = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; depth < MAX_DEPTH && current instanceof Error && !seen.has(current); depth++) {
    seen.add(current);
    const { message, stack } = current;
    const name = (typeof message === 'string' && fromText(message)) || (typeof stack === 'string' && fromText(stack));
    if (name) return name;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}
