import { handoffHrefOf, handoffKeyOf } from '../app/toolIds.ts';

/** What travels: one file, or a `files` list in pick order; `from` names the sending tool for a detour; `unopened`, a pick carried through a reload (carryOnReload.ts). */
type HandoffFile = { fileName: string; fileType?: string; fileBytes: ArrayBuffer };
type HandoffPayload = (HandoffFile | { files: HandoffFile[] }) & { from?: string; unopened?: boolean };

interface SendHandoffOptions {
  /** Where to go. Default: the target's page in the registry (src/lib/app/toolIds.ts). On a localized tool page an English
   * tool route, passed or defaulted, goes to that language's page where one is published (PDK-239). */
  href?: string;
  /** Tests only: jsdom cannot navigate. */
  navigate?: (href: string) => void;
  /** Asked once the bytes are parked; false stays put (a newer run took over while this one saved). */
  proceed?: () => boolean;
}

/**
 * PDK-239: the page a person is on says which tools have a page in its language (`data-handoff-hrefs`,
 * written at build time by ToolStage.astro, keyed by English route). Anything it does not list, and
 * every English page, goes where `href` already points.
 */
function inPageLanguage(href: string): string {
  const table = globalThis.document?.querySelector('[data-handoff-hrefs]')?.getAttribute('data-handoff-hrefs');
  if (!table) return href;
  const [path, query] = href.split('?');
  const localized = (JSON.parse(table) as Record<string, string>)[path];
  if (!localized) return href;
  return query ? `${localized}?${query}` : localized;
}

/** Park without going anywhere, for a receiver that is already open (MERGE-26's Drive tab). Throws when the store would not take the file. */
export async function parkHandoff(target: string, payload: HandoffPayload): Promise<void> {
  const { saveHandoff } = await import('../drafts/draftStore.ts');
  if (!(await saveHandoff(handoffKeyOf(target), payload))) throw new Error('handoff');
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
  await parkHandoff(target, payload);
  if (options.proceed && !options.proceed()) return false;
  const href = inPageLanguage(options.href ?? handoffHrefOf(target) ?? `/${target}/`);
  (options.navigate ?? ((to: string) => { window.location.href = to; }))(href);
  return true;
}
