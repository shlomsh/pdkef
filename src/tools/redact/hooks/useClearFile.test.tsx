import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { forgetTabEntry } from '#lib/drafts/draftRemovalWatch.ts';
import { readRecentFiles, saveDraft } from '#lib/drafts/draftStore.ts';
import { browserId, resetBrowserTrailForTests } from '#lib/telemetry/browserTrail.ts';
import { ToolShellContext } from '#shell/ToolShell.tsx';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import FileButtons from '../components/FileButtons.tsx';
import { takeCleared } from '../lib/cleared.ts';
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

function mount(unsaved: boolean, draftSaveState: 'saved' | 'pending' | 'error' = 'saved') {
  function Bar() {
    const { buttons, dialog } = useClearFile({
      unsaved, file: mine, getFileBytes: () => bytes, onDone: (action) => did.push(action),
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
  it('Erase file erases at once when nothing would be lost, and what was done is handed over before the page and its ids go', async () => {
    const old = secret();
    mount(false);
    pressSecond();
    expect(question().open).toBe(false);
    await gone();
    expect(kept()).toBe(0);
    expect(said()).toEqual(['press_erase', 'clear_file']);
    expect(handedOver).toEqual({ did: [...did], secret: old });
    expect(secret()).not.toBe(old);
    expect(takeCleared()).toBe('own');
  });

  it('Erase file asks first over work that was not downloaded', async () => {
    mount(true);
    pressSecond();
    expect(question().open).toBe(true);
    expect(question().textContent).toContain('mine.pdf and your work on it will be gone from Redact');
    inQuestion('Keep it');
    expect(question().open).toBe(false);
    expect(kept()).toBe(1);
    expect(said()).toEqual(['press_erase', 'cancel_clear']);
    pressSecond();
    inQuestion('Erase file');
    await gone();
    expect(kept()).toBe(0);
    expect(said().slice(2)).toEqual(['press_erase', 'clear_file']);
  });

  it('says so when the file could not be removed, and it can be tried again', async () => {
    mount(false);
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

describe('Next file', () => {
  it.each([
    ['saved', true],
    ['pending', true],
    // Not in recent files: opening another would lose the work, so the shell asks.
    ['error', false],
  ] as const)('with the file %s, the picker opens at once: %s', (draftSaveState, atOnce) => {
    mount(false, draftSaveState);
    act(() => root.querySelector<HTMLButtonElement>('[data-replace]')!.click());
    expect(said()).toEqual(['press_open_another']);
    expect(atOnceAsked).toEqual([atOnce]);
  });
});

it('says once for each file that it has the two buttons', () => {
  function Page({ file }: { file: File | null }) {
    useFileButtons(file, (action) => did.push(action));
    return null;
  }
  const open = (file: File | null) => act(() => { render(<Page file={file} />, root); });
  open(null);
  expect(did).toEqual([]);
  for (const file of [mine, null, mine, new File([], 'second.pdf')]) open(file);
  expect(did).toEqual([{ action: 'see_file_buttons', buttons: 'open_erase' }, { action: 'see_file_buttons', buttons: 'open_erase' }]);
});
