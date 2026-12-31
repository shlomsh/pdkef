// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHUNK_FAILURE_EVENT } from '#lib/app/chunkFailureHandoff.ts';
import { toolNotLoadedScript, watchToolLoad } from './toolNotLoaded.ts';

const root = document.documentElement;
const HINTS = ['data-draft-hint', 'data-editor-restore', 'data-merge-restore', 'data-handoff-pending'];
const notice = () => document.querySelector('#app [role="alert"]');
const island = () => document.querySelector<HTMLElement>('#app astro-island')!;
const fails = (at: Element = island(), error: unknown = new TypeError('Importing a module script failed.')) =>
  at.dispatchEvent(new CustomEvent('astro:hydration-error', { bubbles: true, cancelable: true, detail: { error } }));
const loads = () => { island().removeAttribute('ssr'); island().dispatchEvent(new CustomEvent('astro:hydrate')); };
const reload = vi.fn();
let stop = new AbortController();

beforeEach(() => {
  vi.useFakeTimers();
  reload.mockClear();
  stop = new AbortController();
  root.lang = 'en';
  document.body.innerHTML = '<section id="app"><astro-island ssr><button>Choose file</button></astro-island></section><astro-island id="notes" ssr></astro-island>';
});
afterEach(() => { stop.abort(); for (const hint of HINTS) root.removeAttribute(hint); vi.useRealTimers(); });
const watch = () => watchToolLoad(document, window, reload, stop.signal);

describe('watchToolLoad', () => {
  it('says so, with a way on, when the tool does not load and nothing will reload the page', () => {
    for (const hint of HINTS) root.setAttribute(hint, '1');
    watch();
    fails();
    expect(notice()?.textContent).toContain("This tool hasn't loaded yet.");
    expect(notice()?.textContent).toContain('Your work is still saved on this device.');
    for (const hint of HINTS) expect(root.hasAttribute(hint), hint).toBe(false);
    expect(island().style.display).toBe('none'); // its buttons do nothing
    notice()!.querySelector('button')!.click();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('hands the failure to the reload path, and stays quiet when that will reload the page', () => {
    root.setAttribute('data-draft-hint', '1');
    const heard: unknown[] = [];
    window.addEventListener(CHUNK_FAILURE_EVENT, (event) => { heard.push((event as CustomEvent).detail); event.preventDefault(); }, { once: true });
    watch();
    const error = new TypeError('Importing a module script failed.');
    fails(island(), error);
    expect(heard).toEqual([{ error, onlyThisFileOpen: false }]);
    expect(notice()).toBeNull();
    expect(root.hasAttribute('data-draft-hint')).toBe(true);
  });

  it('does not reload for a tool that loaded and then crashed, which its own boundary reports, and still says so', () => {
    root.setAttribute('data-draft-hint', '1');
    const heard: unknown[] = [];
    window.addEventListener(CHUNK_FAILURE_EVENT, (event) => { heard.push(event); event.preventDefault(); }, { signal: stop.signal });
    watch();
    Object.assign(island(), { Component: () => null }); // Astro sets it once the code is there
    fails(island(), new Error('a bad value'));
    expect(heard).toEqual([]);
    expect(notice()).not.toBeNull();
    expect(root.hasAttribute('data-draft-hint')).toBe(false);
  });

  it('says nothing about saved work to a person who has none', () => {
    watch();
    fails();
    expect(notice()?.textContent).toContain("This tool hasn't loaded yet.");
    expect(notice()?.textContent).not.toContain('saved');
  });

  it('leaves the tool alone when another island on the page fails', () => {
    watch();
    fails(document.querySelector('#notes')!);
    expect(notice()).toBeNull();
    expect(island().style.display).toBe('');
  });

  it('says so after a while when saved work is hidden and the script hangs, and takes it back when the tool loads', () => {
    root.setAttribute('data-draft-hint', '1');
    watch();
    vi.advanceTimersByTime(7000);
    expect(notice()).toBeNull();
    vi.advanceTimersByTime(2000);
    expect(notice()).not.toBeNull();
    expect(root.hasAttribute('data-draft-hint'), 'the tool still reads it').toBe(true);
    expect(island().style.display).toBe('');
    loads();
    expect(notice()).toBeNull();
  });

  it('says it once when a hanging script then fails', () => {
    root.setAttribute('data-draft-hint', '1');
    watch();
    vi.advanceTimersByTime(9000);
    fails();
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(root.hasAttribute('data-draft-hint')).toBe(false);
  });

  it.each([['the tool loaded', true, true], ['nothing is hidden, so the file box is there to use', false, false]])('stays quiet however long it takes when %s', (_name, hint, loaded) => {
    if (hint) root.setAttribute('data-draft-hint', '1');
    watch();
    if (loaded) loads();
    vi.advanceTimersByTime(60_000);
    expect(notice()).toBeNull();
  });

  it.each([['he', 'rtl', 'לנסות שוב'], ['id', 'ltr', 'Coba lagi'], ['fr', 'ltr', 'Try again']])('speaks the language of the page: %s', (lang, dir, again) => {
    root.lang = lang;
    watch();
    fails();
    expect(notice()?.querySelector('button')?.textContent).toBe(again);
    expect((notice() as HTMLElement).dir).toBe(dir);
  });

  it('runs from its own text alone, as the page ships it, and asks for the event the reload path listens to', () => {
    new Function('document', 'window', 'location', toolNotLoadedScript)(document, window, { reload });
    fails();
    expect(notice()).not.toBeNull();
    expect(toolNotLoadedScript).toContain(CHUNK_FAILURE_EVENT);
  });
});
