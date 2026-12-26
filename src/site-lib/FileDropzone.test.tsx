import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { readFileSync } from 'node:fs';
import { drainPromises } from '../test/support/drainPromises.ts';
import { describe, expect, it, vi, afterEach, beforeEach, type Mock } from 'vitest';
import FileDropzone, { tileCopy, isolateNames, LAUNCHER_PICK_EVENT } from './FileDropzone.tsx';
import { englishFileDropzoneMessages as en, getFileDropzoneMessages } from './fileDropzoneMessages';
import { consumeRecentOpen } from '#lib/handoff/fileArrival.ts';
import { cacheRecentFile, saveDraft, saveHandoff, setCurrentEntry, readRecentFiles, loadRecentFile, takeHandoff, removeRecentEntry } from '#lib/drafts/draftStore.ts';
import { RECENT_FILES_META_KEY } from '#lib/drafts/recentFilesKey.js';
import { SAVED_FILES_HINT } from './savedFilesHint.ts';
import { setInputFiles } from '../test/support/setInputFiles.js';
import { waitUntil } from '../test/support/waitUntil.ts';
import { openNewerStore } from '#lib/drafts/newerStore.test-helper.ts';
import { holdDraftStore } from '#lib/drafts/heldStore.test-helper.ts';
import { http, HttpResponse } from 'msw';
import { answerNetwork, server } from '../test/support/network.ts';

answerNetwork();

// The draft store runs for real on fake-indexeddb and the page's own localStorage; the spy sees what the tile
// asked of it. A refused file is a real VersionError from a newer store, a held write is a real held transaction.
vi.mock('#lib/drafts/draftStore.ts', { spy: true });

// The recents index in the store's own storage format: the reader under test parses it for real.
const seedRecents = (entries: Record<string, unknown>[]) => localStorage.setItem(RECENT_FILES_META_KEY, JSON.stringify(entries));

// The store the page already opened is gone and a newer one stands in its place: every save now fails for real.
const refuseStore = () => { indexedDB = new IDBFactory(); return openNewerStore(); };

// A real hand-off parks the file in IndexedDB before the page moves on: wait for every one the tile started.
const landed = async () => {
  await act(async () => { await Promise.all(vi.mocked(saveHandoff).mock.results.map((r) => r.value)); });
  await act(async () => { await drainPromises(); });
};

// The one-file and the file-list shape of what a tile hands to saveHandoff; a test reads the shape it expects.
type HandoffArg = Parameters<typeof saveHandoff>[1];
const isSingleFile = (record: HandoffArg): record is Extract<HandoffArg, { fileName: string }> => 'fileName' in record;
const isFileList = (record: HandoffArg): record is Extract<HandoffArg, { files: unknown }> => 'files' in record;
function singleFile(record: HandoffArg) {
  if (!isSingleFile(record)) throw new Error('expected a one-file hand-off');
  return record;
}
function fileList(record: HandoffArg) {
  if (!isFileList(record)) throw new Error('expected a hand-off of several files');
  return record.files;
}

// What the tile announced to the closing launcher: the detail of the first pick event the spy heard.
function launcherDetail(heard: Mock<(event: Event) => void>): { files: File[]; skipped: File[] } {
  const event = heard.mock.calls[0][0];
  if (!(event instanceof CustomEvent)) throw new Error('the launcher pick event was not a CustomEvent');
  return event.detail;
}

function dropOn(dropzone: HTMLElement, files: File[]) {
  const event = Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer: { files } });
  return act(async () => {
    dropzone.dispatchEvent(event);
    // The handoff path is async (file.arrayBuffer(), then saveHandoff) before it commits.
    await drainPromises();
  }).then(landed);
}

describe('FileDropzone', () => {
  let container: HTMLElement;
  let isMounted = false;

  beforeEach(() => {
    vi.clearAllMocks();
    indexedDB = new IDBFactory();
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    if (isMounted) {
      act(() => render(null, container));
      container.remove();
      isMounted = false;
    }
  });

  function mount(props = {}) {
    isMounted = true;
    container = document.createElement('div');
    container.setAttribute('data-working-area', '');
    document.body.appendChild(container);
    act(() => {
      render(<FileDropzone toolTarget="redact" {...props} />, container);
    });
  }

  it('provides a keyboard-accessible compact picker for one document', () => {
    mount();
    expect(container.querySelector('[data-home-picker]').tagName).toBe('BUTTON');
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    // SITE-42: several files, PDFs and JPEG/PNG photos, routed by routeFiles.
    expect(input.multiple).toBe(true);
    expect(input.accept).toBe('application/pdf,.pdf,image/jpeg,image/png,.jpg,.jpeg,.png');
  });


  describe('the resting line on a touch device', () => {
    const lines = () => [...container.querySelectorAll('[data-home-picker] > span')].map(span => span.textContent);

    it('carries the line without "drop them here" beside the full one; CSS picks', () => {
      mount();
      expect(lines()).toEqual([en.orDropThenPick, 'then pick a tool below']);
      expect(container.querySelector('[data-home-picker] [class*="fine"]')!.textContent).toBe(en.orDropThenPick);
      expect(container.querySelector('[data-home-picker] [class*="coarse"]')!.textContent).toBe(en.thenPick);
    });

    it('keeps a blank line on the closing launcher', () => {
      mount({ final: true });
      expect(lines()).toEqual([en.orDropThem, '\u00a0']);
    });

    it('a note stays one plain line', async () => {
      mount();
      const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
      setInputFiles(input, [new File(['x'], 'a.txt', { type: 'text/plain' })]);
      await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
      expect(lines()).toEqual([en.unsupportedFiles]);
    });

    it('switches in CSS on the pointer, never in JS', () => {
      const css = readFileSync('src/site-lib/FileDropzone.module.css', 'utf8');
      expect(css).toMatch(/@media \(hover: none\) and \(pointer: coarse\) \{\s*\.tile \.fine \{ display: none; \}\s*\.tile \.coarse \{ display: block; \}/);
    });

    it('has the approved clause in every locale', () => {
      expect([en, getFileDropzoneMessages('he'), getFileDropzoneMessages('id')].map(m => m.thenPick))
        .toEqual(['then pick a tool below', 'ואז בחרו כלי למטה', 'lalu pilih alat di bawah']);
    });
  });

  describe('open from Google Drive', () => {
    it('is a plain anchor right after the tile, with the unmodified logo', () => {
      mount();
      const link = container.querySelector('a[href^="/drive/"]');
      expect(link).not.toBeNull();
      expect(link.textContent).toBe('Open from Google Drive');
      expect(link.previousElementSibling?.tagName).toBe('INPUT');
      const logo = link.querySelector('img');
      expect(logo.getAttribute('src')).toBe('/images/brand/google-drive-2026.png');
      expect(logo.getAttribute('alt')).toBe('');
      expect(link.hidden).toBe(false);
    });

    it('on iPhone, points at the file picker instead of linking to /drive/', () => {
      // Forced: jsdom cannot be an iPhone
      const userAgent = vi.spyOn(navigator, 'userAgent', 'get');
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot be an iPhone
      userAgent.mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15');
      mount();
      expect(container.querySelector('a[href^="/drive/"]')).toBeNull();
      const hint = container.querySelector('[data-drive-hint]');
      expect(hint.textContent).toBe('Google Drive? Choose files, then Browse');
      expect(hint.previousElementSibling?.tagName).toBe('INPUT');
      // A <p> would bring the browser's own bottom margin and move the tile when it replaces the link.
      expect(hint.tagName).toBe('DIV');
      // Forced: jsdom cannot go offline
      const onLine = vi.spyOn(navigator, 'onLine', 'get');
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot go offline
      onLine.mockReturnValue(false);
      act(() => { window.dispatchEvent(new Event('offline')); });
      expect(hint.hidden).toBe(true);
      onLine.mockRestore();
      userAgent.mockRestore();
    });

    it('is absent from the closing launcher', () => {
      mount({ final: true });
      expect(container.querySelector('a[href^="/drive/"]')).toBeNull();
    });

    it('returns to the page it came from', () => {
      window.history.pushState({}, '', '/he/');
      mount();
      expect(decodeURIComponent(container.querySelector('a[href^="/drive/"]').getAttribute('href') ?? '')).toContain('/he/');
      window.history.pushState({}, '', '/');
    });

    it('hides while offline and returns when back online', () => {
      mount();
      const link = container.querySelector('a[href^="/drive/"]');
      // Forced: jsdom cannot go offline
      const onLine = vi.spyOn(navigator, 'onLine', 'get');
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot go offline
      onLine.mockReturnValue(false);
      act(() => { window.dispatchEvent(new Event('offline')); });
      expect(link.hidden).toBe(true);
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot go offline
      onLine.mockReturnValue(true);
      act(() => { window.dispatchEvent(new Event('online')); });
      expect(link.hidden).toBe(false);
      onLine.mockRestore();
    });

    it('lights the tile for a file that came back from Drive', async () => {
      await saveHandoff('drive-home', { fileName: 'from-drive.pdf', fileType: 'application/pdf', fileBytes: new ArrayBuffer(4) });
      mount();
      await waitUntil(() => container.querySelector('[data-home-picker]').textContent.includes('from-drive.pdf'));
      expect(takeHandoff).toHaveBeenCalledWith('drive-home');
      expect(container.querySelector('[data-home-picker]').textContent).toContain('from-drive.pdf');
    });

    it('does nothing when no file came back', async () => {
      mount();
      await act(async () => {
        await import('#lib/drafts/draftStore.ts'); // the link reads the store through this lazy import
        await vi.mocked(takeHandoff).mock.results[0].value;
        await drainPromises();
      });
      expect(container.querySelector('[data-home-picker]').textContent).toContain('Choose files');
    });
  });

  describe('recent-file card', () => {
    it('offers the bundled sample when there are no recent files', () => {
      mount();
      const sample = container.querySelector('button[aria-label^="Open bundled sample PDF"]');
      expect(sample).not.toBeNull();
      expect(sample.textContent).toContain('PDkef practice letter.pdf');
      expect(sample.textContent).toContain('opens in Blur & Redact');
      expect(sample.textContent).not.toContain('Bundled sample');
      expect(sample.textContent).not.toContain('Open sample');
      expect(sample.querySelector('img[src="/images/redaction-guide/practice-letter-preview.svg"]')).not.toBeNull();
    });

    it('shows one cached source once', () => {
      seedRecents([{
        id: 'sha256:contract', tool: 'sign', fileName: 'contract.pdf',
        savedAt: Date.now() - 60_000, preview: 'data:image/jpeg;base64,abc',
      }]);
      mount();

      expect(container.querySelectorAll('li')).toHaveLength(1);
      expect(container.textContent).toContain('contract.pdf');
      expect(container.textContent).toContain('Sign & Fill PDF');
      expect(container.querySelector('img[src="data:image/jpeg;base64,abc"]')).not.toBeNull();
      expect(container.querySelector('button[aria-label^="Open recent file"]')).not.toBeNull();
      expect(container.querySelector('button[aria-label^="Open bundled sample PDF"]')).toBeNull();
      expect(container.textContent).not.toContain('Drop PDFs here');
      expect(container.textContent).toContain('or drop them here, then pick a tool below');
    });

    it('renders two cross-tool records of one file once each', async () => {
      // The same file signed and then redacted is two index rows with the same
      // name; each tool's tile must appear exactly once, not once per render pass.
      const now = Date.now();
      seedRecents([
        { id: 'sha256:signed', tool: 'sign', fileName: 'identity.pdf', savedAt: now - 1 },
        { id: 'sha256:redacted', tool: 'redact', fileName: 'identity.pdf', savedAt: now },
      ]);
      mount();
      await act(async () => { await Promise.resolve(); });

      const labelCount = (label: string) => Array.from(container.querySelectorAll('li span'))
        .filter((span) => span.textContent === label).length;
      expect(container.querySelectorAll('li')).toHaveLength(2);
      expect(labelCount('Sign & Fill PDF')).toBe(1);
      expect(labelCount('Blur & Redact')).toBe(1);
    });

    it('brings the practice document back when the files the page was told about are gone', async () => {
      // The hint is set in the <head>, before anything is painted (savedFilesHint.ts), and hides the document.
      document.documentElement.setAttribute(SAVED_FILES_HINT, '1');
      seedRecents([{ id: 'sha256:contract', tool: 'sign', fileName: 'contract.pdf', savedAt: Date.now() }]);
      await mount();
      expect(document.documentElement.hasAttribute(SAVED_FILES_HINT)).toBe(true);

      seedRecents([]);
      await act(async () => { window.dispatchEvent(new Event('storage')); });
      expect(document.documentElement.hasAttribute(SAVED_FILES_HINT)).toBe(false);
      expect(container.querySelector('button[aria-label^="Open bundled sample PDF"]')).not.toBeNull();
    });

    // PDK-219: CSS chooses the first screen's layout from the hint, so it has to follow the files both ways.
    it('keeps the hint in step when files appear on a restore and when the last one goes', async () => {
      const rows = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `sha256:${i}`, tool: 'sign', fileName: `file-${i}.pdf`, savedAt: Date.now() - i }));
      const hint = () => document.documentElement.getAttribute(SAVED_FILES_HINT);
      document.documentElement.removeAttribute(SAVED_FILES_HINT);
      mount();
      await act(async () => { await Promise.resolve(); });
      expect(hint()).toBeNull();

      for (const [count, expected] of [[1, '1'], [3, '1'], [4, '2']] as const) {
        seedRecents(rows(count));
        await act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); });
        expect(hint(), `${count} files`).toBe(expected);
      }

      seedRecents([]);
      await act(async () => { window.dispatchEvent(new Event('storage')); });
      expect(hint()).toBeNull();
    });

    it('renders the starter document before it reads browser storage', async () => {
      // The homepage server-renders this island, and the server has no
      // localStorage. Reading it during the first client render would produce
      // markup the server never emitted, and Preact repairs that mismatch by
      // keeping the server's node and appending its own - which is how
      // duplicate recent tiles shipped once already. Storage may only be read
      // from the mount effect, so the first render must show the starter card
      // even when recent files exist.
      seedRecents([{
        id: 'sha256:contract', tool: 'sign', fileName: 'contract.pdf', savedAt: Date.now(),
      }]);
      isMounted = true;
      container = document.createElement('div');
      container.setAttribute('data-working-area', '');
      document.body.appendChild(container);
      // Deliberately not wrapped in act(): act flushes effects, and the state
      // under test is the render that happens before they run.
      render(<FileDropzone toolTarget="redact" />, container);

      expect(readRecentFiles).not.toHaveBeenCalled();
      expect(container.querySelector('button[aria-label^="Open bundled sample PDF"]')).not.toBeNull();
      expect(container.textContent).not.toContain('contract.pdf');

      // Flush the mount effect the way the browser would, once the first
      // render has already been committed.
      await act(async () => { render(<FileDropzone toolTarget="redact" />, container); });
      expect(readRecentFiles).toHaveBeenCalled();
      expect(container.textContent).toContain('contract.pdf');
      expect(container.querySelector('button[aria-label^="Open bundled sample PDF"]')).toBeNull();
    });

    it('shows no more than six cached files, newest first', () => {
      const now = Date.now();
      seedRecents(Array.from({ length: 8 }, (_, index) => ({
        id: `cached-${index}`,
        tool: index % 2 ? 'redact' : 'sign',
        fileName: `recent-${index}.pdf`,
        savedAt: now - index,
      })));
      mount();

      const names = Array.from(container.querySelectorAll('li')).map((li) => li.textContent);
      expect(names).toHaveLength(6);
      expect(names[0]).toContain('recent-0.pdf');
      expect(names[5]).toContain('recent-5.pdf');
      expect(container.textContent).not.toContain('recent-6.pdf');
    });

    // MEM-03: opening a recent tile no longer asks anything, whether or not
    // it happens to be the file already open in the target tool - once work
    // lives on the entry rather than a per-tool draft slot, there is nothing
    // a second open could overwrite. Replaces the old "resumes the active
    // draft instead of asking to replace it" test, which existed only to
    // prove the since-removed same-file dialog shortcut.
    // Reopening your own document must restore your work, so a recent tile
    // points the tool at the entry and lets it restore - it does NOT hand the
    // file off. A hand-off means "a file the person just dropped", and
    // useEditorDraftPersistence opens one with empty elements and skips the
    // restore branch entirely, which silently threw the work away (reported
    // 2026-09-20). The end-to-end proof is
    // e2e/home/recent-tile-restores-work.spec.js; this pins the mechanism.
    it('opens a recent file by pointer alone, never through the hand-off that discards work', async () => {
      // The record is really in the store, whole PDF and all: the tile still must not read it.
      await cacheRecentFile('sign', { fileName: 'contract.pdf', fileType: 'application/pdf', fileBytes: new TextEncoder().encode('%PDF-1.4').buffer });
      const id = JSON.parse(localStorage.getItem(RECENT_FILES_META_KEY) ?? '[]')[0].id;
      vi.mocked(readRecentFiles).mockClear();
      mount();
      await act(async () => { await Promise.resolve(); });

      await act(async () => {
        container.querySelector('button[aria-label^="Open recent file"]').click();
        await drainPromises();
      });

      expect(container.querySelector('dialog')).toBeNull();
      expect(setCurrentEntry).toHaveBeenCalledWith('sign', id);
      // DEBT-58: the tool page reads this to call its restore a recent open, not a restore.
      expect(consumeRecentOpen('sign')).toBe(true);
      expect(saveHandoff).not.toHaveBeenCalled();
      // And it never reads the entry, which is the difference between a tile
      // that opens and one that hangs: the record carries the whole PDF, and
      // awaiting it on a phone left the tile stuck on "Opening..." with
      // nothing happening (reported 2026-09-20, shipped by the fix above).
      // `recent.tool` is already on the index row the tile was rendered from.
      expect(loadRecentFile).not.toHaveBeenCalled();
    });

    it('opens without waiting on the store, so a slow or blocked read cannot strand the tile', async () => {
      seedRecents([{
        id: 'sha256:slow', tool: 'redact', fileName: 'scan.pdf', savedAt: Date.now(),
      }]);
      // A store that never answers. If opening a tile awaited it at all, the
      // pointer below would never be set and the dropzone would sit busy.
      await holdDraftStore();
      mount();
      await act(async () => { await Promise.resolve(); });

      await act(async () => {
        container.querySelector('button[aria-label^="Open recent file"]').click();
      });

      expect(setCurrentEntry).toHaveBeenCalledWith('redact', 'sha256:slow');
      expect(loadRecentFile).not.toHaveBeenCalled();
    });

    // The wiring half of useNavigatingAway.ts: jsdom cannot restore a frozen
    // page, so this pins that a restore re-enables every control `busy`
    // disables. The restore itself is e2e/home/back-navigation.spec.js.
    it('reopens after a restore, so the next document still opens', async () => {
      const savedAt = Date.now();
      seedRecents([
        { id: 'sha256:first', tool: 'sign', fileName: 'first.pdf', savedAt },
        { id: 'sha256:second', tool: 'sign', fileName: 'second.pdf', savedAt },
      ]);
      mount();
      await act(async () => { await Promise.resolve(); });
      const tiles = () => Array.from(container.querySelectorAll<HTMLButtonElement>('button[aria-label^="Open recent file"]'));

      await act(async () => { tiles()[0].click(); });
      expect(setCurrentEntry).toHaveBeenLastCalledWith('sign', 'sha256:first');
      expect(tiles()[1].disabled).toBe(true);
      expect(container.querySelector('[data-home-picker]').textContent).toContain('Opening');

      await act(async () => {
        const restore = Object.assign(new Event('pageshow'), { persisted: true });
        window.dispatchEvent(restore);
      });

      expect(tiles()[1].disabled).toBe(false);
      expect(container.querySelector('[data-home-picker]').textContent).not.toContain('Opening');
      await act(async () => { tiles()[1].click(); });
      expect(setCurrentEntry).toHaveBeenLastCalledWith('sign', 'sha256:second');
    });

    // MEM-01 folded Merge's entry into the same recency index every other
    // tool's work lives in, so a saved Merge set is an ordinary row from
    // readRecentFiles() now. Merge reached the pointer-only path first, because
    // a file set plus a page plan cannot go through saveHandoff's single-file
    // contract; every tool takes it now, for the reason above. What stays
    // Merge-specific is that it never needs to read the entry's bytes at all.
    it('opens a saved merge set by pointer alone, without even reading its bytes', async () => {
      seedRecents([{
        id: 'sha256:merge-set', tool: 'merge', fileName: 'invoice + 2 more', savedAt: Date.now() - 60_000, pageCount: 7,
      }]);
      mount();
      await act(async () => { await Promise.resolve(); });

      const item = container.querySelector('li');
      expect(item.textContent).toContain('invoice + 2 more');
      expect(item.textContent).toContain('7 pages');

      await act(async () => {
        container.querySelector('button[aria-label^="Open recent file"]').click();
        await drainPromises();
      });

      expect(setCurrentEntry).toHaveBeenCalledWith('merge', 'sha256:merge-set');
      expect(loadRecentFile).not.toHaveBeenCalled();
      expect(saveHandoff).not.toHaveBeenCalled();
    });

    it('draws an empty preview box when a cached file has no preview', () => {
      seedRecents([{
        id: 'sha256:no-preview', tool: 'sign', fileName: 'pdf1.pdf', savedAt: Date.now(),
      }]);
      mount();

      expect(container.querySelector('img:not([src*="google-drive"])')).toBeNull();
      expect(container.textContent).toContain('pdf1.pdf');
    });
  });

  it('indicates file drags across the whole working area', () => {
    mount();
    const event = Object.assign(new Event('dragover', { bubbles: true, cancelable: true }), { dataTransfer: { types: ['Files'] } });
    act(() => { container.dispatchEvent(event); });
    expect(container.hasAttribute('data-drag-over')).toBe(true);
    act(() => { container.dispatchEvent(new Event('dragleave', { bubbles: true })); });
    expect(container.hasAttribute('data-drag-over')).toBe(false);
  });

  // toolTarget is the only mode a production caller ever uses (index.astro
  // mounts this with toolTarget="redact"), so until tests like these existed the
  // only live branch had no coverage at all and shipped a bug that overwrote
  // the user's saved Sign draft with a record the tool could not even restore.
  describe('handing a dropped file to a tool (toolTarget)', () => {
    const pdf = () => new File(['%PDF-1.4'], 'contract.pdf', { type: 'application/pdf' });

    // SITE-42: one PDF no longer goes straight to toolTarget; it waits for a
    // click on a lit toolbar link, so these tests give it a one-link dock and
    // make that click. The hand-off record and failure handling are unchanged.
    let hero: HTMLElement;
    beforeEach(() => {
      hero = document.createElement('div');
      hero.className = 'home-hero';
      hero.innerHTML = '<nav class="home-dock"><a class="app-card" data-tool="sign" href="/sign/"><div class="app-label">Sign PDF</div></a></nav>';
      hero.querySelector('.home-dock').scrollTo = vi.fn();
      document.body.appendChild(hero);
    });
    afterEach(() => hero.remove());
    const chooseSign = () => act(async () => {
      hero.querySelector('a').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await drainPromises();
    }).then(landed);

    function mountTarget() {
      mount();
      return container;
    }

    it('parks the file in a handoff, never in the tool\'s draft', async () => {
      const dropzone = mountTarget();
      await dropOn(dropzone, [pdf()]);
      await chooseSign();

      expect(saveHandoff).toHaveBeenCalledTimes(1);
      const [tool, record] = vi.mocked(saveHandoff).mock.calls[0];
      expect(tool).toBe('sign');
      expect(singleFile(record).fileName).toBe('contract.pdf');
      expect(singleFile(record).fileType).toBe('application/pdf');
      expect(singleFile(record).fileBytes.byteLength).toBeGreaterThan(0);
      expect(record.from).toBe('home');

      // The bug this replaces: writing the drop into the draft key destroyed
      // whatever was saved there. Nothing here may touch a draft.
      expect(saveDraft).not.toHaveBeenCalled();
    });

    // index.astro always passes `href`, so the click-to-choose picker is a
    // navigating link there in production - but FileDropzone still supports a
    // plain file input when `href` is omitted, and that path has to hand off
    // exactly the same way a drop does, reading the FileList before resetting
    // the input (see setInputFiles.js's own note on why that order matters).
    it('parks the file in a handoff when chosen via the file input too', async () => {
      mount();
      const input = container.querySelector<HTMLInputElement>('input[type="file"]');

      await act(async () => {
        setInputFiles(input, [pdf()]);
      });
      await waitUntil(() => container.querySelector('[data-home-picker]').textContent.includes('contract.pdf'));
      await chooseSign();

      expect(saveHandoff).toHaveBeenCalledTimes(1);
      expect(vi.mocked(saveHandoff).mock.calls[0][0]).toBe('sign');
      expect(singleFile(vi.mocked(saveHandoff).mock.calls[0][1]).fileName).toBe('contract.pdf');
      expect(input.value).toBe('');
    });

    // MEM-03: dropping a file that would replace what's open in the target
    // tool no longer asks anything - the file it replaces is never gone,
    // only parked in recents, so there is nothing left to confirm. Replaces
    // the three tests that used to cover the "Open this instead?" dialog's
    // ask/cancel/confirm cycle.
    it('hands a dropped file straight to the target tool, with no confirmation', async () => {
      const dropzone = mountTarget();
      await dropOn(dropzone, [pdf()]);
      await chooseSign();

      expect(container.querySelector('dialog')).toBeNull();
      expect(saveHandoff).toHaveBeenCalledTimes(1);
      expect(singleFile(vi.mocked(saveHandoff).mock.calls[0][1]).fileName).toBe('contract.pdf');
    });

    it('ignores an empty drop', async () => {
      const dropzone = mountTarget();
      await dropOn(dropzone, []);
      expect(saveHandoff).not.toHaveBeenCalled();
    });

    it('reports an error, and never navigates, if handoff storage fails', async () => {
      await refuseStore();
      const area = mountTarget();
      await dropOn(area, [pdf()]);
      await chooseSign();
      expect(await vi.mocked(saveHandoff).mock.results[0].value).toBe(false);
      expect(container.querySelector('[data-home-picker] [data-tone="note"]')?.textContent).toContain('could not save this file');
      expect(container.querySelector('[role="alert"]')).toBeNull();
    });

    // SITE-42: used to assert the "use Merge PDF below" error; several PDFs
    // now go straight to Merge (see the routing describe below).
    it('sends several dropped PDFs to Merge instead of refusing them', async () => {
      const area = mountTarget();
      await dropOn(area, [pdf(), pdf()]);
      expect(saveHandoff).toHaveBeenCalledTimes(1);
      expect(vi.mocked(saveHandoff).mock.calls[0][0]).toBe('merge');
      expect(container.querySelector('[role="alert"]')).toBeNull();
    });

  });

  describe('tileCopy', () => {
    const noteFile = new File(['x'], 'a.pdf', { type: 'application/pdf' });
    it('a note replaces the line in every state and leaves the title alone', () => {
      const note = 'Left out: a.txt';
      expect(tileCopy({ choice: null, opening: null, busy: false, note }, en))
        .toEqual({ title: 'Choose files', line: note, tone: 'note', choosing: false });
      expect(tileCopy({ choice: null, opening: null, busy: true, note }, en))
        .toEqual({ title: 'Opening…', line: note, tone: 'note', choosing: false });
      expect(tileCopy({ choice: { files: [noteFile], tools: ['sign'] }, opening: null, busy: false, note }, en))
        .toEqual({ title: 'a.pdf', line: note, tone: 'note', choosing: true });
      expect(tileCopy({ choice: null, opening: { title: 'a.pdf', tool: 'Sign PDF' }, busy: true, note }, en))
        .toEqual({ title: 'a.pdf', line: note, tone: 'note', choosing: false });
    });
    it('an empty note changes nothing', () => {
      expect(tileCopy({ choice: null, opening: null, busy: false, note: '' }, en))
        .toEqual({ title: 'Choose files', line: en.orDropThenPick, tone: 'plain', choosing: false });
    });
    const file = new File(['x'], 'a.pdf', { type: 'application/pdf' });
    it('rest, busy, choosing and opening each get their own title and line', () => {
      expect(tileCopy({ choice: null, opening: null, busy: false }, en)).toEqual({ title: 'Choose files', line: en.orDropThenPick, tone: 'plain', choosing: false });
      expect(tileCopy({ choice: null, opening: null, busy: true }, en)).toMatchObject({ title: 'Opening…', choosing: false });
      expect(tileCopy({ choice: { files: [file], tools: ['sign'] }, opening: null, busy: false }, en))
        .toEqual({ title: 'a.pdf', line: 'Now pick a tool below', tone: 'plain', choosing: true });
      expect(tileCopy({ choice: null, opening: { title: '3 files', tool: 'Merge PDF' }, busy: true }, en))
        .toEqual({ title: '3 files', line: 'Opening Merge PDF…', tone: 'plain', choosing: false });
      expect(tileCopy({ choice: null, opening: { title: 'a.pdf', tool: 'Sign PDF' }, busy: true }, en))
        .toEqual({ title: 'a.pdf', line: 'Opening Sign PDF…', tone: 'plain', choosing: false });
    });
  });

  describe('routing picked files (SITE-42)', () => {
    const LABELS = {
      redact: 'Redact PDF', sign: 'Sign PDF', merge: 'Merge PDF', 'image-to-pdf': 'Image to PDF', 'pdf-to-image': 'PDF to Image',
      split: 'Split PDF', compress: 'Compress PDF', 'compress-image': 'Compress Image', unlock: 'Unlock PDF', 'organize-pdf': 'Edit PDF Pages',
    };
    const pdf = (name = 'a.pdf') => new File(['%PDF'], name, { type: 'application/pdf' });
    const photo = (name = 'p.jpg') => new File(['jpg'], name, { type: 'image/jpeg' });
    let hero: HTMLElement, dock: HTMLElement, back: HTMLAnchorElement, realLocation: PropertyDescriptor | undefined, scrollIntoView: Mock<Element['scrollIntoView']>;
    const link = (tool: string) => dock.querySelector(`[data-tool="${tool}"]`);
    const picker = () => container.querySelector<HTMLButtonElement>('[data-home-picker]');
    const flush = () => act(async () => { await drainPromises(); });
    const pick = async (files: File[], root: HTMLElement = container) => {
      await act(async () => {
        setInputFiles(root.querySelector('input[type="file"]'), files);
        await drainPromises();
      });
      await landed();
    };
    const lit = () => [...dock.querySelectorAll('[data-fits]')].map((a) => a.dataset.tool);

    beforeEach(() => {
      hero = document.createElement('div');
      hero.className = 'home-hero';
      hero.innerHTML = '<nav class="home-dock">' + Object.entries(LABELS).map(([t, l]) =>
        `<a class="app-card" data-tool="${t}" href="/${t}/"><div class="app-label">${l}</div></a>`).join('') + '</nav>';
      document.body.appendChild(hero);
      dock = hero.querySelector('.home-dock');
      dock.scrollTo = vi.fn();
      back = document.createElement('a');
      back.setAttribute('data-workspace-return', '');
      back.href = '#home-tour';
      back.addEventListener('click', (e) => e.preventDefault());
      document.body.appendChild(back);
      realLocation = Object.getOwnPropertyDescriptor(window, 'location');
      Object.defineProperty(window, 'location', { configurable: true, value: { href: '/', search: '' } });
      scrollIntoView = vi.fn();
      Element.prototype.scrollIntoView = scrollIntoView;
    });
    afterEach(() => {
      hero.remove();
      back.remove();
      if (realLocation) Object.defineProperty(window, 'location', realLocation);
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    it('opens Merge for several PDFs, lighting it on the way', async () => {
      mount();
      await pick([pdf('a.pdf'), pdf('b.pdf')]);
      expect(saveHandoff).toHaveBeenCalledTimes(1);
      const [key, record] = vi.mocked(saveHandoff).mock.calls[0];
      expect(key).toBe('merge');
      expect(fileList(record).map((f) => f.fileName)).toEqual(['a.pdf', 'b.pdf']);
      expect(fileList(record)[0].fileType).toBe('application/pdf');
      expect(fileList(record)[0].fileBytes.byteLength).toBeGreaterThan(0);
      expect(window.location.href).toBe('/merge/');
      expect(hero.hasAttribute('data-picking')).toBe(true);
      expect(lit()).toEqual(['merge']);
      expect(picker().textContent).toContain('2 files');
      expect(picker().textContent).toContain('Opening Merge PDF…');
    });

    it('opens Image to PDF for several photos, naming types from extensions when the browser gives none', async () => {
      mount();
      await pick([new File(['x'], 'one.JPG'), new File(['y'], 'two.png')]);
      const [key, record] = vi.mocked(saveHandoff).mock.calls[0];
      expect(key).toBe('image-to-pdf');
      expect(fileList(record).map((f) => f.fileType)).toEqual(['image/jpeg', 'image/png']);
      expect(window.location.href).toBe('/image-to-pdf/');
    });

    it('keeps the fill-mode param on the way out', async () => {
      window.location.search = '?next=0';
      mount();
      await pick([pdf(), pdf('b.pdf')]);
      expect(window.location.href).toBe('/merge/?next=0');
    });

    it('waits for a choice on one PDF: attributes, name, prompt, focus on the first lit link in dock order', async () => {
      mount();
      await pick([pdf('contract.pdf')]);
      expect(saveHandoff).not.toHaveBeenCalled();
      expect(hero.hasAttribute('data-picking')).toBe(true);
      expect(picker().hasAttribute('data-picking')).toBe(true);
      expect(lit()).toEqual(['redact', 'sign', 'merge', 'pdf-to-image', 'split', 'compress', 'unlock', 'organize-pdf']);
      expect(picker().textContent).toContain('contract.pdf');
      expect(picker().textContent).toContain('Change');
      expect(picker().textContent).toContain('Now pick a tool below');
      expect(container.querySelector('[aria-live="polite"]').textContent).toBe('Now pick a tool below');
      expect(document.activeElement).toBe(link('redact'));
      expect(dock.scrollTo).toHaveBeenCalledTimes(1);
      expect(vi.mocked(dock.scrollTo).mock.calls[0][0]).toMatchObject({ left: expect.any(Number) });
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    // The dock's edge fades are 40px wide at either end: the first lit tool
    // lands clear of the start fade, and on an RTL page the start is the right.
    it.each([
      ['ltr', { left: 300, right: 380 }, -56 + 300],
      ['rtl', { left: 20, right: 100 }, 100 - 375 + 56],
    ])('scrolls the first lit tool clear of the start edge fade (%s)', async (direction, rect, expected) => {
      dock.style.direction = direction;
      dock.getBoundingClientRect = () => ({ left: 0, right: 375 }) as DOMRect;
      link('redact').getBoundingClientRect = () => rect as DOMRect;
      mount();
      await pick([new File(['x'], 'photo.jpg', { type: 'image/jpeg' })]);
      expect(vi.mocked(dock.scrollTo).mock.calls[0][0]).toMatchObject({ left: expected });
    });

    // Merge takes photos too, but only alongside a PDF does the toolbar offer it (MERGE-22).
    it('lights Redact and the two image tools for one photo, not Merge', async () => {
      mount();
      await pick([photo()]);
      expect(lit()).toEqual(['redact', 'image-to-pdf', 'compress-image']);
      expect(document.activeElement).toBe(link('redact'));
    });

    it('hands the file to the clicked lit tool, Compress Image under the compress key', async () => {
      mount();
      await pick([photo('p.jpg')]);
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      await act(async () => { link('compress-image').dispatchEvent(click); });
      await waitUntil(() => window.location.href === '/compress-image/');
      await flush();
      expect(click.defaultPrevented).toBe(true);
      const [key, record] = vi.mocked(saveHandoff).mock.calls[0];
      expect(key).toBe('compress');
      expect(singleFile(record).fileName).toBe('p.jpg');
      expect(singleFile(record).fileType).toBe('image/jpeg');
      expect(window.location.href).toBe('/compress-image/');
    });

    it('leaves a dimmed link a plain link', async () => {
      mount();
      await pick([pdf()]);
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      await act(async () => { link('image-to-pdf').dispatchEvent(click); await flush(); });
      expect(click.defaultPrevented).toBe(false);
      expect(saveHandoff).not.toHaveBeenCalled();
      expect(window.location.href).toBe('/');
    });

    const expectRest = () => {
      expect(hero.hasAttribute('data-picking')).toBe(false);
      expect(picker().hasAttribute('data-picking')).toBe(false);
      expect(lit()).toEqual([]);
      expect(picker().textContent).toContain('Choose files');
      expect(container.querySelector('[aria-live="polite"]').textContent).toBe('');
    };

    it('returns to rest on Escape, and stops listening for it and for dock clicks', async () => {
      mount();
      await pick([pdf()]);
      await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
      expectRest();
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      await act(async () => { link('sign').dispatchEvent(click); await flush(); });
      expect(click.defaultPrevented).toBe(false);
      expect(saveHandoff).not.toHaveBeenCalled();
    });

    it('returns to rest on a tile click and opens the picker again', async () => {
      mount();
      await pick([pdf()]);
      const open = vi.spyOn(container.querySelector('input[type="file"]'), 'click');
      await act(async () => { picker().click(); });
      expectRest();
      expect(open).toHaveBeenCalled();
    });

    it('returns to rest when the page comes back from the back/forward cache', async () => {
      mount();
      await pick([pdf(), pdf('b.pdf')]);
      expect(picker().disabled).toBe(true);
      await act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); });
      expectRest();
      expect(picker().disabled).toBe(false);
    });

    it('opens Merge for PDFs and photos together, one multi record in pick order', async () => {
      mount();
      await pick([photo('p.jpg'), pdf('a.pdf')]);
      expect(saveHandoff).toHaveBeenCalledTimes(1);
      const [key, record] = vi.mocked(saveHandoff).mock.calls[0];
      expect(key).toBe('merge');
      expect(fileList(record).map((f) => f.fileName)).toEqual(['p.jpg', 'a.pdf']);
      expect(fileList(record).map((f) => f.fileType)).toEqual(['image/jpeg', 'application/pdf']);
      expect(window.location.href).toBe('/merge/');
      expect(lit()).toEqual(['merge']);
    });

    it('says what it takes when nothing is usable, and opens nothing', async () => {
      mount();
      await pick([new File(['x'], 'notes.txt', { type: 'text/plain' })]);
      expect(container.querySelector('[data-home-picker] [data-tone="note"]').textContent).toBe('Choose PDFs, or JPEG and PNG photos.');
      expect(saveHandoff).not.toHaveBeenCalled();
      expect(lit()).toEqual([]);
    });

    it('names what it left out alongside the routed outcome', async () => {
      mount();
      await pick([pdf(), new File(['x'], 'a.txt', { type: 'text/plain' }), new File(['x'], 'b.docx')]);
      expect(container.querySelector('[data-home-picker] [data-tone="note"]').textContent).toBe(`Left out: ${isolateNames([{ name: 'a.txt' }, { name: 'b.docx' }])}`);
      expect(container.querySelector('[aria-live="polite"]').textContent).toContain('Left out:');
      expect(container.querySelector('[aria-live="assertive"]').textContent).toBe('');
      expect(lit()).toHaveLength(8);
    });

    // PDK-189: the first screen's document is a letter to redact, the closing card's a form to sign.
    it.each([
      { from: 'the first screen', props: {}, tool: 'redact', file: 'practice-letter.pdf', name: 'PDkef practice letter.pdf' },
      { from: 'the closing card', props: { toolTarget: 'sign', final: true }, tool: 'sign', file: 'sample.pdf', name: 'PDkef practice form.pdf' },
    ])('opens the practice document from $from straight in $tool', async ({ props, tool, file, name }) => {
      const bytes = new Uint8Array(readFileSync(`public/images/redaction-guide/${file}`));
      window.location.href = 'http://localhost:3000/';
      const seen: Request[] = [];
      server.use(http.get(`/images/redaction-guide/${file}`, ({ request }) => {
        seen.push(request);
        return new HttpResponse(bytes, { headers: { 'content-type': 'application/pdf' } });
      }));
      mount(props);
      await act(async () => { await Promise.resolve(); });
      const tile = [...container.querySelectorAll('button')].find((button) => button.textContent.includes(name))!;
      await act(async () => { tile.click(); });
      await waitUntil(() => window.location.href === `/${tool}/`);
      await flush();
      expect(seen.map((r) => `${r.method} ${r.url}`)).toEqual([`GET http://localhost:3000/images/redaction-guide/${file}`]);
      expect(vi.mocked(saveHandoff).mock.calls[0][0]).toBe(tool);
      expect(singleFile(vi.mocked(saveHandoff).mock.calls[0][1]).fileName).toBe(name);
      expect(lit()).toEqual([]);
    });

    it('closing launcher: several files open directly', async () => {
      mount({ final: true });
      await pick([pdf(), photo('q.png')]);
      expect(vi.mocked(saveHandoff).mock.calls[0][0]).toBe('merge');
      expect(window.location.href).toBe('/merge/');
    });

    it('closing launcher: one file clicks the return link and tells the first screen, waking nothing itself', async () => {
      const clicked = vi.fn();
      back.addEventListener('click', clicked);
      const heard = vi.fn<(event: Event) => void>();
      window.addEventListener(LAUNCHER_PICK_EVENT, heard);
      mount({ final: true });
      const f = pdf('far.pdf');
      await pick([f]);
      window.removeEventListener(LAUNCHER_PICK_EVENT, heard);
      expect(clicked).toHaveBeenCalledTimes(1);
      expect(heard).toHaveBeenCalledTimes(1);
      expect(launcherDetail(heard).files.map((x) => x.name)).toEqual(['far.pdf']);
      expect(LAUNCHER_PICK_EVENT).toBe('pdkef:launcher-pick');
      expect(saveHandoff).not.toHaveBeenCalled();
      expect(lit()).toEqual([]);
      expect(hero.hasAttribute('data-picking')).toBe(false);
    });

    it('the first-screen launcher enters the waiting state on that event', async () => {
      mount();
      await act(async () => {
        window.dispatchEvent(new CustomEvent(LAUNCHER_PICK_EVENT, { detail: { files: [pdf('far.pdf')] } }));
      });
      expect(picker().textContent).toContain('far.pdf');
      expect(lit()).toHaveLength(8);
      expect(document.activeElement).toBe(link('redact'));
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    describe('review findings', () => {
      const ARROW = 'svg[viewBox="0 0 40 72"]';
      // `held`: the test forced a hand-off that never finishes, so there is nothing to wait for.
      const clickLink = (tool: string, init: MouseEventInit = {}, held = false) => {
        const click = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
        return act(async () => { link(tool).dispatchEvent(click); await flush(); }).then(held ? undefined : landed).then(() => click);
      };

      it('draws the tile arrow on the first screen only, not in the closing launcher', () => {
        mount();
        expect(picker().querySelector(ARROW)).not.toBeNull();
        act(() => render(null, container));
        mount({ final: true });
        expect(picker().querySelector(ARROW)).toBeNull();
      });

      // Real Mobile Safari never runs a second, later draw-on animation on the head
      // path (only its round cap shows, as a dot), so shaft and head are one path
      // drawn in one stroke; the same drawing, revealed shaft first, then head.
      it('draws the arrow as one stroke, shaft then head', () => {
        mount();
        const paths = picker().querySelectorAll(`${ARROW} path`);
        expect(paths).toHaveLength(1);
        // Two subpaths (shaft, then head) in the one path element.
        expect(paths[0].getAttribute('d')?.match(/M/g)).toHaveLength(2);
        expect(paths[0].getAttribute('pathLength')).toBe('1');
      });

      it('keeps waiting, lit and retryable when the hand-off of a clicked tool fails', async () => {
        mount();
        await pick([pdf('contract.pdf')]);
        await refuseStore();
        await clickLink('sign');
        expect(saveHandoff).toHaveBeenCalledTimes(1);
        expect(await vi.mocked(saveHandoff).mock.results[0].value).toBe(false);
        expect(hero.hasAttribute('data-picking')).toBe(true);
        expect(lit()).toHaveLength(8);
        expect(container.querySelector('[data-home-picker] [data-tone="note"]').textContent).toBe(en.handoffFailed);
        expect(picker().disabled).toBe(false);
        expect(picker().textContent).toContain('contract.pdf');
        expect(picker().textContent).toContain(en.handoffFailed);
        indexedDB = new IDBFactory(); // the store is back
        await clickLink('sign');
        expect(saveHandoff).toHaveBeenCalledTimes(2);
        expect(window.location.href).toBe('/sign/');
      });

      it('rests the dock and the tile when the hand-off of several files fails', async () => {
        mount();
        await refuseStore();
        await pick([pdf('a.pdf'), pdf('b.pdf')]);
        expect(await vi.mocked(saveHandoff).mock.results[0].value).toBe(false);
        expect(hero.hasAttribute('data-picking')).toBe(false);
        expect(lit()).toEqual([]);
        expect(picker().disabled).toBe(false);
        expect(picker().textContent).toContain('Choose files');
      });

      it('hands off the bytes read at pick time, even when the picked file stops being readable while it waits', async () => {
        mount();
        const f = pdf('contract.pdf');
        const read = f.arrayBuffer.bind(f);
        let readable = true;
        f.arrayBuffer = () => (readable ? read() : Promise.reject(new DOMException('gone', 'NotReadableError')));
        await pick([f]);
        readable = false;
        expect(lit()).toHaveLength(8);
        await clickLink('sign');
        expect(saveHandoff).toHaveBeenCalledTimes(1);
        const [key, record] = vi.mocked(saveHandoff).mock.calls[0];
        expect(key).toBe('sign');
        expect(singleFile(record).fileName).toBe('contract.pdf');
        expect(new TextDecoder().decode(singleFile(record).fileBytes)).toBe('%PDF');
        expect(window.location.href).toBe('/sign/');
      });

      it('names a picked file that cannot be read, and lights nothing', async () => {
        mount();
        const f = pdf('contract.pdf');
        f.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotReadableError'));
        await pick([f]);
        expect(container.querySelector('[data-home-picker] [data-tone="note"]').textContent).toBe(`Left out: ${isolateNames([f])}`);
        expect(hero.hasAttribute('data-picking')).toBe(false);
        expect(lit()).toEqual([]);
        expect(picker().textContent).toContain('Choose files');
      });

      it('hands off once when a second lit tool is clicked while the first is in flight', async () => {
        mount();
        await pick([pdf()]);
        await holdDraftStore();
        await clickLink('sign', {}, true);
        await clickLink('merge', {}, true);
        expect(saveHandoff).toHaveBeenCalledTimes(1);
      });

      it('tells the person which tool is opening, with the file name, after a click', async () => {
        mount();
        await pick([pdf('contract.pdf')]);
        await holdDraftStore();
        await clickLink('sign', {}, true);
        expect(picker().textContent).toContain('contract.pdf');
        expect(picker().textContent).toContain('Opening Sign PDF…');
        expect(picker().textContent).not.toContain('Change');
        expect(picker().textContent).not.toContain('1 files');
      });

      it('clears an earlier error when the closing launcher passes one file up', async () => {
        mount({ final: true });
        await pick([new File(['x'], 'notes.txt', { type: 'text/plain' })]);
        expect(container.querySelector('[data-tone="note"]')).not.toBeNull();
        await pick([pdf('far.pdf')]);
        expect(container.querySelector('[data-tone="note"]')).toBeNull();
      });

      const restore = () => act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); });
      const txt = (name = 'a.txt') => new File(['x'], name, { type: 'text/plain' });
      const noteOf = () => container.querySelector('[data-home-picker] [data-tone="note"]');
      const unreadable = (name: string) => { const f = pdf(name); f.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotReadableError')); return f; };
      const escape = (init = {}) => act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...init })); });

      it('lets a lit tool open again after a restore from the back/forward cache', async () => {
        mount();
        await pick([pdf('a.pdf')]);
        await clickLink('sign');
        expect(saveHandoff).toHaveBeenCalledTimes(1);
        await restore();
        await pick([pdf('b.pdf')]);
        await clickLink('sign');
        expect(saveHandoff).toHaveBeenCalledTimes(2);
      });

      // Kept as a source pin: jsdom has no cascade. Guards b76fb6f9: a bare `.note` loses to `.tile span`, so the error note would not get its colour.
      it('styles the note with a selector at least as specific as `.tile span`', () => {
        const css = readFileSync('src/site-lib/FileDropzone.module.css', 'utf8');
        expect(css).toMatch(/\.tile\s+\.note\s*\{[^}]*var\(--color-danger\)/);
      });

      it('clears the note on Escape, on the tile click, and on a restore', async () => {
        mount();
        await pick([pdf(), txt()]);
        expect(noteOf()).not.toBeNull();
        await escape();
        expect(noteOf()).toBeNull();
        await pick([pdf(), txt()]);
        await act(async () => { picker().click(); });
        expect(noteOf()).toBeNull();
        await pick([pdf('a.pdf'), pdf('b.pdf'), txt()]);
        expect(noteOf()).not.toBeNull();
        await restore();
        expect(noteOf()).toBeNull();
      });

      it('speaks failures assertively and the left-out list with the prompt politely', async () => {
        mount();
        const polite = () => container.querySelector('[aria-live="polite"]').textContent;
        const assertive = () => container.querySelector('[aria-live="assertive"]').textContent;
        expect(assertive()).toBe('');
        await pick([pdf('c.pdf'), txt()]);
        expect(polite()).toBe(`Left out: ${isolateNames([txt()])}. Now pick a tool below`);
        expect(assertive()).toBe('');
        await refuseStore();
        await clickLink('sign');
        expect(await vi.mocked(saveHandoff).mock.results[0].value).toBe(false);
        expect(assertive()).toBe(en.handoffFailed);
        expect(polite()).toBe('Now pick a tool below');
      });

      it('closing launcher: rests on "or drop them here", sets no note on a choice, and passes the left-out files up', async () => {
        const heard = vi.fn<(event: Event) => void>();
        window.addEventListener(LAUNCHER_PICK_EVENT, heard);
        mount({ final: true });
        expect(picker().textContent).toContain('or drop them here');
        expect(picker().textContent).not.toContain('pick a tool below');
        await pick([pdf('far.pdf'), txt('b.txt')]);
        window.removeEventListener(LAUNCHER_PICK_EVENT, heard);
        expect(noteOf()).toBeNull();
        expect(launcherDetail(heard).skipped.map((x) => x.name)).toEqual(['b.txt']);
      });

      it('closing launcher: sends read copies, and the first screen does not read them again', async () => {
        const heard = vi.fn<(event: Event) => void>();
        window.addEventListener(LAUNCHER_PICK_EVENT, heard);
        mount({ final: true });
        const f = pdf('far.pdf');
        await pick([f]);
        window.removeEventListener(LAUNCHER_PICK_EVENT, heard);
        const sent = launcherDetail(heard).files[0];
        expect(sent).not.toBe(f);
        expect(new TextDecoder().decode(await sent.arrayBuffer())).toBe('%PDF');
        act(() => render(null, container));
        mount();
        const gone = pdf('far.pdf');
        gone.arrayBuffer = () => Promise.reject(new Error('gone'));
        await act(async () => { window.dispatchEvent(new CustomEvent(LAUNCHER_PICK_EVENT, { detail: { files: [gone], skipped: [] } })); await flush(); });
        expect(lit()).toHaveLength(8);
      });

      it('ends the wait when several files open instead, so a failed hand-off does not say "pick a tool"', async () => {
        mount();
        await pick([pdf('one.pdf')]);
        await refuseStore();
        await pick([pdf('a.pdf'), pdf('b.pdf')]);
        expect(await vi.mocked(saveHandoff).mock.results[0].value).toBe(false);
        expect(picker().textContent).not.toContain('Now pick a tool below');
        expect(picker().textContent).toContain('Choose files');
        expect(lit()).toEqual([]);
      });

      it('shows the busy tile while the bytes are read', async () => {
        mount();
        let finish: () => void = () => { throw new Error('arrayBuffer was never read'); };
        const slow = pdf('slow.pdf');
        slow.arrayBuffer = () => new Promise<ArrayBuffer>((r) => { finish = () => r(new ArrayBuffer(4)); });
        await pick([slow]);
        expect(picker().textContent).toContain('Opening…');
        await act(async () => { finish(); await flush(); });
        expect(picker().textContent).toContain('slow.pdf');
        expect(picker().textContent).not.toContain('Opening…');
      });

      it('lets a newer pick win over a slower, older read', async () => {
        mount();
        let finish: () => void = () => { throw new Error('arrayBuffer was never read'); };
        const slow = pdf('old.pdf');
        slow.arrayBuffer = () => new Promise<ArrayBuffer>((r) => { finish = () => r(new ArrayBuffer(4)); });
        await pick([slow]);
        await pick([pdf('new.pdf')]);
        await act(async () => { finish(); await flush(); });
        expect(picker().textContent).toContain('new.pdf');
        expect(picker().textContent).not.toContain('old.pdf');
      });

      it('routes the readable files again and names the unreadable ones', async () => {
        mount();
        await pick([pdf('good.pdf'), unreadable('bad.pdf')]);
        expect(lit()).toHaveLength(8);
        expect(picker().textContent).toContain('good.pdf');
        expect(noteOf().textContent).toBe(`Left out: ${isolateNames([{ name: 'bad.pdf' }])}`);
        await pick([pdf('g1.pdf'), pdf('g2.pdf'), unreadable('bad.pdf')]);
        expect(vi.mocked(saveHandoff).mock.calls[0][0]).toBe('merge');
        expect(fileList(vi.mocked(saveHandoff).mock.calls[0][1]).map((f) => f.fileName)).toEqual(['g1.pdf', 'g2.pdf']);
        expect(vi.mocked(saveHandoff).mock.calls[0][1].from).toBe('home');
      });

      it('shows only the left-out note when nothing can be read', async () => {
        mount();
        await pick([unreadable('a.pdf'), unreadable('b.pdf')]);
        expect(noteOf().textContent).toBe(`Left out: ${isolateNames([{ name: 'a.pdf' }, { name: 'b.pdf' }])}`);
        expect(noteOf().textContent).not.toContain(en.handoffFailed);
        expect(lit()).toEqual([]);
        expect(saveHandoff).not.toHaveBeenCalled();
      });

      it('ignores an Escape someone already handled, or one pressed inside an open dialog', async () => {
        mount();
        await pick([pdf()]);
        const stop = (e: Event) => e.preventDefault();
        window.addEventListener('keydown', stop, true);
        await escape();
        window.removeEventListener('keydown', stop, true);
        expect(lit()).toHaveLength(8);
        const dialog = document.createElement('dialog');
        dialog.setAttribute('open', '');
        dialog.innerHTML = '<button>ok</button>';
        document.body.appendChild(dialog);
        dialog.querySelector('button').focus();
        await escape();
        dialog.remove();
        expect(lit()).toHaveLength(8);
      });

      it('moves focus back to the tile after Escape', async () => {
        mount();
        await pick([pdf()]);
        expect(document.activeElement).toBe(link('redact'));
        await escape();
        expect(document.activeElement).toBe(picker());
      });

      it('isolates each name for bidi so mixed Hebrew and Latin names keep their order', () => {
        expect(isolateNames([{ name: 'a.txt' }, { name: 'דוח.docx' }])).toBe('⁨a.txt⁩, ⁨דוח.docx⁩');
        expect(isolateNames([])).toBe('');
      });

      it.each([['ctrl', { ctrlKey: true }], ['meta', { metaKey: true }], ['shift', { shiftKey: true }], ['alt', { altKey: true }], ['middle button', { button: 1 }]])(
        'leaves a %s-click on a lit tool to the browser', async (_, init) => {
          mount();
          await pick([pdf()]);
          const click = await clickLink('sign', init);
          expect(click.defaultPrevented).toBe(false);
          expect(saveHandoff).not.toHaveBeenCalled();
        });
    });
  });
  describe('removing recents (MEM-30)', () => {
    const two = () => [
      { id: 'sha256:first', tool: 'sign', fileName: 'first.pdf', savedAt: Date.now() },
      { id: 'sha256:second', tool: 'sign', fileName: 'second.pdf', savedAt: Date.now() },
    ];
    const confirm = async (label: string) => {
      const button = Array.from(container.querySelectorAll('dialog button')).find((x) => x.textContent === label);
      if (!button) throw new Error(`no dialog button labelled ${label}`);
      await act(async () => { button.click(); });
    };
    const tiles = () => container.querySelectorAll<HTMLButtonElement>('button[aria-label^="Open recent file"]');

    it('keeps the tile and shows a message when the removal fails', async () => {
      seedRecents(two());
      mount();
      await act(async () => { await Promise.resolve(); });
      await refuseStore();
      await act(async () => { container.querySelector('button[aria-label^="Remove first.pdf"]').click(); });
      await confirm('Remove');
      expect(removeRecentEntry).toHaveBeenCalledWith('sha256:first');
      await act(async () => { expect(await vi.mocked(removeRecentEntry).mock.results[0].value).toBe(false); });
      expect(tiles()).toHaveLength(2);
      expect(container.textContent).toContain("That didn't work. Please try again.");
    });

    it('drops the tile when the removal succeeds', async () => {
      seedRecents(two());
      mount();
      await act(async () => { await Promise.resolve(); });
      await act(async () => { container.querySelector('button[aria-label^="Remove first.pdf"]').click(); });
      await confirm('Remove');
      await waitUntil(() => expect(tiles()).toHaveLength(1));
      expect(removeRecentEntry).toHaveBeenCalledWith('sha256:first');
      expect(container.textContent).not.toContain("That didn't work");
    });
  });
});
