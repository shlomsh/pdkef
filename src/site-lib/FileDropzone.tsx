import { useEffect, useRef, useState } from 'preact/hooks';
import { routeFiles, handoffKeyFor, type FileRoute } from './routeFiles.ts';
import { sendHandoff } from '#lib/handoff/sendHandoff.ts';
import { readPickedFile } from '#lib/files/readPickedFile.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { codeFailed, workFailed } from '#lib/telemetry/failed.ts';
import { setCurrentEntry } from '#lib/drafts/draftStore.ts';
import { noteRecentOpen } from '#lib/handoff/fileArrival.ts';
import { useNavigatingAway } from '#lib/hooks/useNavigatingAway.ts';
import RecentFiles, { type RecentFileItem } from './RecentFiles.tsx';
import { useHomeRecents } from './useHomeRecents.ts';
import styles from './FileDropzone.module.css';
import PracticeTile from './PracticeTile.tsx';
import { PRACTICE_DOCUMENTS, type PracticeTool } from './sampleDocument.ts';
import DriveLink from './DriveLink.tsx';
import { withFillModeParam } from './withFillModeParam.ts';
import { labelOf, pageForToolId } from '#lib/app/toolIds.ts';
import { englishFileDropzoneMessages, type FileDropzoneMessages } from './fileDropzoneMessages';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { withIslandBoundary } from '#lib/telemetry/IslandErrorBoundary.tsx';
import { englishRecentFilesMessages, type RecentFilesMessages } from './recentFilesMessages';

/**
 * The closing launcher cannot light a toolbar it has scrolled away from, so it sends the pick up to the first screen's island.
 * @testSeam
 */
export const LAUNCHER_PICK_EVENT = 'pdkef:launcher-pick';

const TYPE_BY_EXTENSION: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
/** Edit PDF Pages filters strictly by type, so a file the browser left untyped gets one from its extension. */
const fileTypeOf = (file: File) =>
  file.type || TYPE_BY_EXTENSION[file.name.split('.').pop()?.toLowerCase() ?? ''] || 'application/pdf';

/* The bytes are read when the file is picked, not when a tool is tapped: an iOS file from the Files
   picker can stop being readable while it waits for a tool. Everything after this works on the copies. */
/* Each file on its own: one that cannot be read is named, the rest carry on. */
async function readCopies(files: File[]): Promise<{ copies: File[]; unreadable: File[] }> {
  const settled = await Promise.allSettled(files.map(async file =>
    new File([await readPickedFile(file, 'Home', files)], file.name, { type: fileTypeOf(file), lastModified: file.lastModified })));
  return {
    copies: settled.flatMap(result => (result.status === 'fulfilled' ? [result.value] : [])),
    unreadable: files.filter((_, index) => settled[index].status === 'rejected'),
  };
}

/**
 * Each name in its own bidi isolate (U+2068 ... U+2069), so a Hebrew name beside a Latin one keeps its place in the list.
 * @testSeam
 */
export const isolateNames = (files: readonly { name: string }[]) =>
  files.map(file => `\u2068${file.name}\u2069`).join(', ');

/** What the two screen-reader regions say: failures at once, everything else politely, the prompt last. Pure. */
function liveMessages(
  state: { note: string; failed: boolean; waiting: boolean },
  messages: FileDropzoneMessages,
) {
  return {
    alert: state.failed ? state.note : '',
    status: [state.failed ? '' : state.note, state.waiting ? messages.pickAToolBelow : ''].filter(Boolean).join('. '),
  };
}

type Choice = { files: File[]; tools: string[] };
type Opening = { title: string; tool: string };

/** What the tile says. Pure, so the states are testable without a DOM. A note (a failure or a
    "Left out" list) takes the second line in every state; the title stays. */
/** @testSeam */
export function tileCopy(
  state: { choice: Choice | null; opening: Opening | null; busy: boolean; note?: string; final?: boolean },
  messages: FileDropzoneMessages,
) {
  const tone = state.note ? 'note' as const : 'plain' as const;
  const withLine = (title: string, line: string, choosing: boolean) =>
    ({ title, line: state.note || line, tone, choosing });
  if (state.opening) {
    return withLine(state.opening.title, formatMessage(messages.openingTool, { tool: state.opening.tool }), false);
  }
  if (state.choice) {
    const { files } = state.choice;
    return withLine(files.length === 1 ? files[0].name : formatMessage(messages.fileCount, { count: files.length }), messages.pickAToolBelow, true);
  }
  return withLine(state.busy ? messages.opening : messages.chooseFiles, state.final ? messages.orDropThem : messages.orDropThenPick, false);
}

/* The toolbar belongs to the page, not to this island: its links are static
   anchors that work without JavaScript, and while files wait the island only
   marks them with attributes (CSS dims, rings and fades from there). All of
   that DOM wiring lives in these helpers. */
const dockLinks = () => [...document.querySelectorAll<HTMLAnchorElement>('.home-dock a[data-tool]')];
const dockLink = (tool: string) => dockLinks().find(link => link.dataset.tool === tool);
const linkLabel = (link: HTMLAnchorElement | undefined, fallback: string) =>
  link?.querySelector('.app-label')?.textContent?.trim() || fallback;

function restDock() {
  document.querySelector('.home-hero')?.removeAttribute('data-picking');
  dockLinks().forEach(link => link.removeAttribute('data-fits'));
}

/** Marks the links that fit and returns the first one in dock order. */
function lightDock(tools: string[]) {
  document.querySelector('.home-hero')?.setAttribute('data-picking', '');
  const fits = dockLinks().filter(link => tools.includes(link.dataset.tool ?? ''));
  fits.forEach(link => link.setAttribute('data-fits', ''));
  return fits[0];
}

const DOCK_FADE_CLEARANCE = 56;

/* Scrolls the dock itself, never the page. scrollIntoView also scrolls the
   overflow-hidden ancestors of the pinned hero, which pushed the header down
   under a blank band the first time this was built. */
function wakeDock(tools: string[]) {
  const first = lightDock(tools);
  const dock = first?.closest<HTMLElement>('.home-dock');
  if (!first || !dock) return undefined;
  // Clear of the 40px edge fade at the dock's start, which is the right on an RTL page.
  const link = first.getBoundingClientRect();
  const box = dock.getBoundingClientRect();
  const left = getComputedStyle(dock).direction === 'rtl'
    ? dock.scrollLeft + link.right - box.right + DOCK_FADE_CLEARANCE
    : dock.scrollLeft + link.left - box.left - DOCK_FADE_CLEARANCE;
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  dock.scrollTo({ left, behavior: calm ? 'instant' : 'smooth' });
  first.focus({ preventScroll: true });
  return first;
}

const totalBytes = (files: File[]) => files.reduce((sum, file) => sum + file.size, 0);

const leftOutNote = (messages: FileDropzoneMessages, skipped: File[]) =>
  skipped.length ? formatMessage(messages.leftOut, { names: isolateNames(skipped) }) : '';

/** The line under the tile's title. `touchLine`: at rest a touch screen has nothing to drop, so both render and CSS shows one. */
function TileLine({ line, note, touchLine }: { line: string; note: boolean; touchLine: string | null }) {
  if (touchLine !== null) return <><span class={styles.fine}>{line}</span><span class={styles.coarse}>{touchLine}</span></>;
  return <span class={note ? styles.note : undefined} data-tone={note ? 'note' : undefined} title={note ? line : undefined}>{line}</span>;
}

function FileDropzone({
  toolTarget,
  final = false,
  messages = englishFileDropzoneMessages,
  recentFilesMessages,
  // LOC-09: what the practice document's caption calls its tool. Defaults to the
  // name a recent file's tile gives it, which is the dock's.
  toolDisplayName,
  // Where a hand-off lands, per tool slug. A localized home page passes the
  // hrefs its dock already resolved (the locale's own edition where one is
  // published, else the English page), so dropping a file on /he/ opens
  // /he/sign/ like the dock card beside it does, not the English /sign/.
  // The draft store and the recents cache stay keyed by the bare slug.
  toolHrefs,
}: {
  /** The tool the practice document opens in, which decides which of the two it is. */
  toolTarget: PracticeTool;
  final?: boolean;
  messages?: FileDropzoneMessages;
  recentFilesMessages?: RecentFilesMessages;
  toolDisplayName?: string;
  toolHrefs?: Record<string, string>;
}) {
  const toolHref = (tool: string) => toolHrefs?.[tool] ?? `/${tool}/`;
  // `null` means "browser storage has not been read yet", and it is the state
  // both the server render and the client's first render start from, so the
  // two agree by construction. That agreement is the whole point: recent files
  // live in localStorage, no server render can know about them, and Preact
  // repairs a hydration mismatch by keeping the server's nodes and appending
  // its own - which is how the duplicate tiles fixed in 203b204 reached
  // production. Never read storage in a render body or a useState initializer
  // here; the mount effect below is the only thing that may.
  const recentMessages = recentFilesMessages ?? englishRecentFilesMessages;
  // MEM-30: focus goes to the picker, since the control that was pressed left with its tile.
  const { recents, removeRecent } = useHomeRecents(ok => {
    setError(ok ? '' : recentMessages.removeFailed);
    if (ok) tile.current?.focus({ preventScroll: true });
  });
  const [error, setError] = useState('');
  // Disables every tile, the picker and the drop target while it is set, so it
  // is the hook's flag rather than a plain useState (../lib/useNavigatingAway.ts).
  const [busy, setBusy] = useNavigatingAway();
  // SITE-42: one file waits for a tool in the toolbar (`choice`), or several
  // are on their way to the one tool that takes them (`opening`). Both start
  // empty so the server render and the first client render agree.
  const [choice, setChoice] = useState<Choice | null>(null);
  const [opening, setOpening] = useState<Opening | null>(null);
  // The picked bytes are being read. Not a navigation, so a plain flag: it shows the busy tile
  // but never blocks a newer pick.
  const [reading, setReading] = useState(false);
  const latestPick = useRef(0);
  const container = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const tile = useRef<HTMLButtonElement>(null);
  // Set synchronously on the first accepted click on a lit tool, so a second
  // click before the first hand-off settles cannot write an orphan hand-off.
  const handing = useRef(false);

  // MEM-03: no more "Open this instead?" - once work lives on the entry
  // rather than a per-tool draft slot, opening a file here overwrites
  // nothing, so a hand-off is just park-the-bytes-then-navigate.
  // Resolves true once navigation is under way. On failure it shows the error
  // and frees the page, and leaves the dock and the tile's copy to the caller.
  const handOff = async (files: File[], tool: string = toolTarget, href = toolHref(tool)) => {
    handing.current = true;
    setBusy(true);
    try {
      const records = await Promise.all(files.map(async file => ({
        fileName: file.name, fileType: fileTypeOf(file), fileBytes: await file.arrayBuffer(),
      })));
      await sendHandoff(handoffKeyFor(tool), records.length === 1 ? { ...records[0], from: 'home' } : { files: records, from: 'home' }, { href: withFillModeParam(href, window.location.search) });
      return true;
    } catch (err) {
      reportError('handoff', workFailed('HomeHandoff', err, { op: 'write', bytes: totalBytes(files), files: files.length, target: tool }), 'home_handoff');
      setError(messages.handoffFailed);
      handing.current = false;
      setBusy(false);
      return false;
    }
  };
  const enterChoice = (route: Extract<FileRoute, { kind: 'choose' }>) => {
    setError(leftOutNote(messages, route.skipped));
    setChoice({ files: route.files, tools: route.tools });
  };
  const handleFiles = async (files: FileList | File[]) => {
    const incoming = Array.from(files || []);
    if (!incoming.length || busy) return;
    const first = routeFiles(incoming);
    if (first.kind === 'none') {
      setError(messages.unsupportedFiles);
      return;
    }
    // Reading comes first, and the newest pick wins: a slower, older read is dropped.
    const pick = ++latestPick.current;
    setChoice(null);
    setReading(true);
    const { copies, unreadable } = await readCopies(first.files);
    if (pick !== latestPick.current) return;
    setReading(false);
    const skipped = [...first.skipped, ...unreadable];
    if (!copies.length) {
      setError(leftOutNote(messages, skipped));
      return;
    }
    const route = routeFiles(copies);
    if (route.kind === 'none') return;
    if (route.kind === 'choose' && final) {
      // The closing launcher wakes nothing itself: it scrolls up, and the first screen shows what was left out.
      setError('');
      document.querySelector<HTMLElement>('[data-workspace-return]')?.click();
      window.dispatchEvent(new CustomEvent(LAUNCHER_PICK_EVENT, { detail: { files: copies, skipped } }));
      return;
    }
    if (route.kind === 'choose') { enterChoice({ ...route, skipped }); return; }
    setError(leftOutNote(messages, skipped));
    const link = dockLink(route.tool);
    setOpening({ title: formatMessage(messages.fileCount, { count: copies.length }), tool: linkLabel(link, labelOf(route.tool)) });
    if (!final) lightDock([route.tool]);
    if (!await handOff(route.files, route.tool, link?.getAttribute('href') ?? undefined)) {
      setOpening(null);
      restDock();
    }
  };
  // Opening a recent tile is a pointer move and a navigation, nothing more.
  // The entry already holds the bytes and the work; the tool restores itself
  // from the pointer on the next load, or (a tool with no draft restore of its
  // own) its hand-off intake opens it on noteRecentOpen's one-shot mark.
  //
  // It must stay synchronous. Reading the entry first, to learn which tool it
  // belongs to, meant awaiting a record that carries the whole PDF out of
  // IndexedDB for a single string - and on a phone, with a large scan, that
  // read can be slow enough (or block outright) to leave the tile stuck on
  // "Opening..." with nothing happening (reported 2026-09-20). `recent.tool`
  // is already on the index row this tile was rendered from: it is the label
  // printed under the thumbnail, so if it were wrong the tile would be
  // visibly wrong too.
  //
  // It must not hand the file off either. A hand-off means "a file the person
  // just dropped", so useEditorDraftPersistence's beforeRestore opens it with
  // empty elements and an empty history and returns true, short-circuiting the
  // branch that loads the saved work. That rule is right for a dropped file,
  // which really is newer than anything the pointer names. A recent tile is
  // the opposite case, and opening your own saved document through the
  // brand-new-file door is what discarded it (also 2026-09-20).
  const openRecent = (recent: RecentFileItem) => {
    if (busy || !recent.cacheId || !recent.tool) return;
    setBusy(true);
    setCurrentEntry(recent.tool, recent.cacheId);
    noteRecentOpen(recent.tool);
    window.location.href = withFillModeParam(toolHref(pageForToolId(recent.tool)?.slug ?? recent.tool), window.location.search);
  };

  useEffect(() => {
    const ownArea = container.current?.closest<HTMLElement>('[data-working-area]');
    // The whole first screen is a drop target, not just the picker tile. This
    // used to be `.home-scene`, the wrapper that held the launcher and the
    // demo side by side; that wrapper is gone now the demo is a sibling after
    // the dock (so mobile reading order matches what is on screen), and the
    // hero is the element that still spans exactly the pinned stage.
    const stage = final ? null : document.querySelector<HTMLElement>('.home-hero');
    const areas = [...new Set([ownArea, stage].filter(Boolean))] as HTMLElement[];
    const cleanups = areas.map(area => {
      const over = (event: DragEvent) => {
        if (!event.dataTransfer?.types.includes('Files')) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'copy';
        area.dataset.dragOver = '';
      };
      const leave = (event: DragEvent) => {
        if (!area.contains(event.relatedTarget as Node)) delete area.dataset.dragOver;
      };
      const drop = (event: DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
        for (const target of areas) delete target.dataset.dragOver;
        if (event.dataTransfer) void handleFiles(event.dataTransfer.files); // reason: readCopies settles every read and handOff catches its own failure
      };
      area.addEventListener('dragover', over);
      area.addEventListener('dragleave', leave);
      area.addEventListener('drop', drop);
      return () => {
        area.removeEventListener('dragover', over);
        area.removeEventListener('dragleave', leave);
        area.removeEventListener('drop', drop);
      };
    });
    return () => cleanups.forEach(cleanup => cleanup());
  }, [busy, final]);
  // Waiting for a tool: light the toolbar, and let a lit link, Escape or the
  // tile end the wait. One dock listener, present only while waiting; a dimmed
  // link is never intercepted, it stays a plain link to its page.
  useEffect(() => {
    if (!choice) return;
    wakeDock(choice.tools);
    const dock = document.querySelector('.home-dock');
    const pickTool = (event: Event) => {
      const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-fits]');
      const { metaKey, ctrlKey, shiftKey, altKey, button } = event as MouseEvent;
      if (!link || metaKey || ctrlKey || shiftKey || altKey || button !== 0) return;
      event.preventDefault();
      if (handing.current) return;
      const tool = link.dataset.tool ?? '';
      setOpening({ title: choice.files.length === 1 ? choice.files[0].name : formatMessage(messages.fileCount, { count: choice.files.length }), tool: linkLabel(link, tool) });
      void handOff(choice.files, tool, link.getAttribute('href') ?? undefined).then(ok => { if (!ok) setOpening(null); }); // reason: handOff catches its own failure and resolves false
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if ((document.activeElement as Element | null)?.closest?.('dialog[open]')) return;
      setChoice(null);
      setError('');
      tile.current?.focus({ preventScroll: true });
    };
    dock?.addEventListener('click', pickTool);
    document.addEventListener('keydown', escape);
    return () => {
      dock?.removeEventListener('click', pickTool);
      document.removeEventListener('keydown', escape);
      restDock();
    };
  }, [choice]);
  // A page restored from the back/forward cache comes back with its state: every flag of the
  // navigation that left is reset here. The closing launcher's pick comes up from the far end.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      handing.current = false;
      setChoice(null);
      setOpening(null);
      setError('');
      restDock();
    };
    window.addEventListener('pageshow', restored);
    const picked = (event: Event) => {
      const { files, skipped = [] } = (event as CustomEvent<{ files: File[]; skipped?: File[] }>).detail;
      const route = routeFiles(files);
      if (route.kind === 'choose') enterChoice({ ...route, skipped: [...route.skipped, ...skipped] });
    };
    if (!final) window.addEventListener(LAUNCHER_PICK_EVENT, picked);
    return () => { window.removeEventListener(LAUNCHER_PICK_EVENT, picked); window.removeEventListener('pageshow', restored); };
  }, [final]);
  const practice = PRACTICE_DOCUMENTS[toolTarget];
  const openPractice = async () => {
    let status: number | 'unknown' = 'unknown';
    try {
      const response = await fetch(practice.href);
      status = response.status;
      if (!response.ok) throw new Error('sample');
      if (busy) return;
      setError('');
      // The practice document has its own tool, so it skips the routing.
      await handOff([new File([await response.blob()], practice.fileName, { type: 'application/pdf' })]);
    } catch (err) {
      reportError('handoff', codeFailed('HomeLoadSample', err, { asset: 'sample', status }), 'load_sample');
      setError(messages.sampleLoadFailed);
    }
  };
  const practiceTool = toolDisplayName ?? recentMessages.toolTitles?.[toolTarget] ?? labelOf(toolTarget);
  const practiceTile = <PracticeTile
    document={practice}
    caption={formatMessage(messages.practiceDocumentCaption, { tool: practiceTool })}
    label={final ? undefined : formatMessage(recentMessages.openSampleAriaLabel, { name: practice.fileName })}
    lazy={final} slim={!final}
    busy={busy}
    onOpen={openPractice}
  />;
  const { title, line, tone, choosing } = tileCopy({ choice, opening, busy: busy || reading, note: error, final }, messages);
  const failed = [messages.handoffFailed, messages.sampleLoadFailed, messages.unsupportedFiles, recentMessages.removeFailed].includes(error);
  const live = liveMessages({ note: error, failed, waiting: !!choice && !opening }, messages);
  return (
    <div ref={container} class={final ? styles.final : styles.launcher}>
      {final ? practiceTile : <RecentFiles
        files={recents ?? []}
        starter={practiceTile}
        onOpenRecent={openRecent}
        onRemoveRecent={removeRecent}
        busy={busy}
        messages={recentFilesMessages}
      />}
      <button type="button" ref={tile} class={styles.tile} data-home-picker data-picking={choice ? '' : undefined} disabled={busy}
        onClick={() => { setChoice(null); setError(''); input.current?.click(); }}>
        <svg width="36" height="42" viewBox="0 0 36 42" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <path d="M6 2h16l9 9v28H6zM22 2v10h9M12 26h13M18.5 19.5v13" />
        </svg>
        <strong class={styles.title}><bdi class={styles.name}>{title}</bdi>{choosing && <em class={styles.change}>{messages.change}</em>}</strong>
        <TileLine line={line} note={tone === 'note'} touchLine={!error && !choice && !opening ? (final ? '\u00a0' : messages.thenPick) : null} />
        {!final && <svg class={styles.arrow} viewBox="0 0 40 72" aria-hidden="true" focusable="false">
          {/* One path, shaft then head: Mobile Safari never runs a second, later draw-on on a separate head path. */}
          <path pathLength={1} d="M36 6C22 2 8 8 7 22C6 34 16 38 18 30C20 22 6 22 7 40C8 52 13 60 16 67M7 61L15.8 67.6L19 56.5" />
        </svg>}
      </button>
      <input ref={input} type="file" multiple accept="application/pdf,.pdf,image/jpeg,image/png,.jpg,.jpeg,.png" hidden onChange={event => {
        const files = Array.from(event.currentTarget.files || []);
        event.currentTarget.value = '';
        void handleFiles(files); // reason: readCopies settles every read and handOff catches its own failure
      }} />{!final && <DriveLink label={messages.openFromDrive} pickerHint={messages.driveInPicker} onFiles={handleFiles} />}
      {/* Always present, so a screen reader hears them fill in; visually hidden. Failures interrupt, the rest waits its turn. */}
      <span class="sr-only" aria-live="assertive">{live.alert}</span>
      <span class="sr-only" aria-live="polite">{live.status}</span>
    </div>
  );
}

export default withIslandBoundary(FileDropzone, 'FileDropzone');
