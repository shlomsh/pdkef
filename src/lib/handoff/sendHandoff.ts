import { handoffHrefOf, handoffKeyOf } from '../app/toolIds.ts';
import { markReported, reportError } from '../telemetry/errorReport.ts';
import { WorkError } from '../telemetry/diagnosedError.ts';
import { codeFailed, known } from '../telemetry/failed.ts';

/** The on-device store would not take a file on its way to another tool. The store reports why; blocked storage is quiet. */
class HandoffNotStored extends WorkError {
  constructor(target: string, bytes: number | 'unknown') {
    super('HandoffNotStored', 'the file for the next tool was not stored', { op: 'write', bytes, target });
  }
}

const sizeOf = (payload: HandoffPayload) => ('files' in payload ? payload.files : [payload]).reduce((sum, file) => sum + file.fileBytes.byteLength, 0);

/** What travels: one file, or a `files` list in pick order; `from` names the sending tool for a detour; `unopened`, a pick carried through a reload (carryOnReload.ts). */
type HandoffFile = { fileName: string; fileType?: string; fileBytes: ArrayBuffer };
type HandoffPayload = (HandoffFile | { files: HandoffFile[] }) & { from?: string; unopened?: boolean };

/** Whether this device is offline, and whether it holds a page. */
type Device = { offline: () => boolean; has: (path: string) => Promise<boolean> };

const thisDevice: Device = {
  offline: () => globalThis.navigator?.onLine === false,
  has: async (path) => !!(await globalThis.caches?.match(path)),
};

interface SendHandoffOptions {
  /** Where to go. Default: the target's page in the registry (src/lib/app/toolIds.ts). On a localized tool page an English
   * tool route, passed or defaulted, goes to that language's page where one is published (PDK-239). */
  href?: string;
  /** Tests only: jsdom cannot navigate. */
  navigate?: (href: string) => void;
  /** Tests only: jsdom is always online and has no Cache Storage. */
  device?: Device;
  /** Asked once the bytes are parked; false stays put (a newer run took over while this one saved). */
  proceed?: () => boolean;
}

/**
 * PDK-239: the page a person is on says which tools have a page in its language (`data-handoff-hrefs`,
 * written at build time by ToolStage.astro, keyed by English route). Anything it does not list, and
 * every English page, goes where `href` already points. So does an offline hand-off to a language page
 * this device has not cached: those are not precached, and the worker would answer with the home page.
 */
async function inPageLanguage(href: string, device: Device): Promise<string> {
  const table = globalThis.document?.querySelector('[data-handoff-hrefs]')?.getAttribute('data-handoff-hrefs');
  if (!table) return href;
  const [path, query] = href.split('?');
  const localized = (JSON.parse(table) as Record<string, string>)[path];
  if (!localized) return href;
  if (device.offline() && !(await device.has(localized))) return href;
  return query ? `${localized}?${query}` : localized;
}

/** Park without going anywhere, for a receiver that is already open (MERGE-26's Drive tab). Throws when the store would not take the file. */
export async function parkHandoff(target: string, payload: HandoffPayload): Promise<void> {
  const { saveHandoff } = await import('../drafts/draftStore.ts');
  if (await saveHandoff(handoffKeyOf(target), payload)) return;
  const error = new HandoffNotStored(target, known(sizeOf(payload)));
  markReported(error); // the store reported why, so a caller that reports what it catches adds no second one
  throw error;
}

/** Take back what `parkHandoff` parked when nothing will open it (carryOnReload.ts: a reload called off after its flush). The store reports its own failure. */
export async function unparkHandoff(target: string): Promise<void> {
  const [{ commitHandoff }, { clearHandoffPending }] = await Promise.all([import('../drafts/draftStore.ts'), import('./handoffPending.ts')]);
  await commitHandoff(handoffKeyOf(target));
  clearHandoffPending(handoffKeyOf(target));
}

/**
 * ARCH-38: the one "park the file for the next tool, then go there" every hand-off runs through.
 * `target` is the receiving tool's id (or page slug). Resolves true once navigation is under way,
 * false when `proceed` declined. Throws when the store would not take the file, so a caller's own
 * `catch` shows its one quiet failure line (the store has already reported it).
 *
 * The store stays a dynamic import: it is only needed once a result is being handed off, so it is
 * out of the eager graph of every tool.
 */
export async function sendHandoff(target: string, payload: HandoffPayload, options: SendHandoffOptions = {}): Promise<boolean> {
  try {
    await parkHandoff(target, payload);
    if (options.proceed && !options.proceed()) return false;
    const href = await inPageLanguage(options.href ?? handoffHrefOf(target) ?? `/${target}/`, options.device ?? thisDevice);
    (options.navigate ?? ((to: string) => { window.location.href = to; }))(href);
    return true;
  } catch (error) {
    if (error instanceof HandoffNotStored) throw error;
    // The store's chunk, the offline cache or the page's language table: every caller only shows its failure line.
    reportError('handoff', codeFailed('HandoffSend', error, { asset: 'handoff', bytes: known(sizeOf(payload)), target }), 'send_handoff');
    markReported(error);
    throw error;
  }
}
