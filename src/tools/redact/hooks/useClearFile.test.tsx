import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { forgetTabEntry } from '#lib/drafts/draftRemovalWatch.ts';
import { readRecentFiles, saveDraft } from '#lib/drafts/draftStore.ts';
import { browserId, forgetDocuments, resetBrowserTrailForTests } from '#lib/telemetry/browserTrail.ts';
import { ToolShellContext } from '#shell/ToolShell.tsx';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import FileButtons from '../components/FileButtons.tsx';
import { takeCleared } from '../lib/cleared.ts';
import { buttonsOf, fileButtons, type FileButtons as Version } from '../lib/fileButtons.ts';
import type { PlainAction } from '../lib/plainActions.ts';
import useClearFile from './useClearFile.tsx';
import useFileButtons from './useFileButtons.ts';

const bytes = new TextEncoder().encode('%PDF-1.4 mine').buffer;
const mine = new File([bytes], 'mine.pdf');
const secret = () => JSON.parse(localStorage.getItem('pdkef:trail') ?? '{}').secret;

let root: HTMLElement;
let did: PlainAction[];
let atOnceAsked: unknown[];
/** What had been noted when it was handed over, and whether the ids were still the old ones. */
let handedOver: { did: PlainAction[]; secret: string } | null;
beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  indexedDB = new IDBFactory();
  forgetTabEntry();
  resetBrowserTrailForTests();
  did = [];
  atOnceAsked = [];
  handedOver = null;
  root = document.body.appendChild(document.createElement('div'));
  await browserId();
  await saveDraft('redact', { fileName: 'mine.pdf', fileType: 'application/pdf', fileBytes: bytes, elements: [] });
});
afterEach(() => {
  act(() => render(null, root));
  root.remove();
});

function mount(version: Version, unsaved: boolean, draftSaveState: 'saved' | 'pending' | 'error' = 'saved') {
  function Bar() {
    const { buttons, dialog } = useClearFile({
      version, unsaved, file: mine, getFileBytes: () => bytes, onDone: (action) => did.push(action),
      sendNow: () => { handedOver = { did: [...did], secret: secret() }; },
    });
    return <>{dialog}<FileButtons {...buttons} disabled={false} /></>;
  }
  const shell = { requestReplace: (atOnce?: unknown) => { atOnceAsked.push(atOnce); }, requestClear: () => {}, draftSaveState };
  act(() => render(<ToolShellContext.Provider value={shell}><Bar /></ToolShellContext.Provider>, root));
}
const question = () => root.querySelector<HTMLDialogElement>('dialog')!;
const pressSecond = () => act(() => root.querySelector<HTMLButtonElement>('[data-clear-file]')!.click());
const inQuestion = (name: string) => act(() => [...question().querySelectorAll('button')].find((b) => b.textContent === name)!.click());
const kept = () => readRecentFiles().length;
const gone = () => waitUntil(() => sessionStorage.getItem('pdkef:just-cleared') !== null);
const said = () => did.map(({ action }) => action);

describe('the two buttons about the whole file', () => {
  it('Clear asks, and what was done is handed over before the page and its ids go', async () => {
    const old = secret();
    mount('replace_clear', false);
    pressSecond();
    expect(question().open).toBe(true);
    expect(kept()).toBe(1);
    inQuestion('Cancel');
    expect(said()).toEqual(['press_clear', 'cancel_clear']);
    pressSecond();
    inQuestion('Clear');
    await gone();
    expect(kept()).toBe(0);
    expect(handedOver).toEqual({ did: [...did], secret: old });
    expect(said().slice(2)).toEqual(['press_clear', 'clear_file']);
    expect(secret()).not.toBe(old);
    expect(takeCleared()).toEqual({ practice: false, erased: false });
  });

  it('Erase file erases at once when nothing would be lost', async () => {
    mount('open_erase', false);
    pressSecond();
    expect(question().open).toBe(false);
    await gone();
    expect(kept()).toBe(0);
    expect(said()).toEqual(['press_erase', 'clear_file']);
    expect(takeCleared()).toEqual({ practice: false, erased: true });
  });

  it('Erase file asks first over work that was not downloaded', async () => {
    mount('open_erase', true);
    pressSecond();
    expect(question().open).toBe(true);
    expect(question().textContent).toContain('mine.pdf and your work on it will be gone from Redact');
    inQuestion('Keep it');
    expect(question().open).toBe(false);
    expect(kept()).toBe(1);
    expect(said()).toEqual(['press_erase', 'cancel_clear']);
  });

  it('says so when the file could not be removed, and it can be tried again', async () => {
    mount('open_erase', false);
    const store = indexedDB;
    indexedDB = { open: () => { throw new Error('no'); } } as unknown as IDBFactory;
    pressSecond();
    await waitUntil(() => question().open);
    expect(question().textContent).toContain("That didn't work");
    indexedDB = store;
    inQuestion('Erase file');
    await gone();
    expect(kept()).toBe(0);
  });
});

describe('the first button', () => {
  it.each([
    ['replace_clear', 'saved', 'press_replace', false],
    ['open_erase', 'saved', 'press_open_another', true],
    ['open_erase', 'pending', 'press_open_another', true],
    // Not in recent files: opening another would lose the work, so the shell asks.
    ['open_erase', 'error', 'press_open_another', false],
  ] as const)('%s with the file %s: says %s, and the picker opens at once: %s', (version, draftSaveState, action, atOnce) => {
    mount(version, false, draftSaveState);
    act(() => root.querySelector<HTMLButtonElement>('[data-replace]')!.click());
    expect(said()).toEqual([action]);
    expect(atOnceAsked).toEqual([atOnce]);
  });
});

describe('which two a browser has', () => {
  it('is half and half', () => {
    expect([...'0123456789abcdef'].map(buttonsOf).filter((version) => version === 'open_erase')).toHaveLength(8);
  });

  it('can be asked for by address, and is then not counted', async () => {
    for (const version of ['open_erase', 'replace_clear'] as const) {
      history.replaceState({}, '', `?buttons=${version}`);
      expect(await fileButtons()).toEqual({ version, counted: false });
    }
    history.replaceState({}, '', location.pathname);
  });

  it('follows the id that events go under, and is said once for each file', async () => {
    const { version } = await fileButtons();
    expect(version).toBe(buttonsOf(await browserId()));
    await forgetDocuments();
    expect(await fileButtons()).toEqual({ version, counted: true });
    function Page({ file }: { file: File | null }) {
      useFileButtons(file, (action) => did.push(action));
      return null;
    }
    const open = (file: File | null) => act(async () => { render(<Page file={file} />, root); });
    await open(null);
    expect(did).toEqual([]);
    await open(mine);
    await waitUntil(() => did.length === 1);
    for (const file of [null, mine, new File([], 'second.pdf')]) await open(file);
    await waitUntil(() => did.length === 2);
    expect(did).toEqual([{ action: 'see_file_buttons', buttons: version }, { action: 'see_file_buttons', buttons: version }]);
  });
});
