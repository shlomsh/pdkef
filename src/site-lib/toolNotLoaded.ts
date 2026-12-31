/**
 * PDK-309: a tool page whose own script did not load says so and offers a way on. With saved work the page hides its
 * file box until that script runs (`data-draft-hint`, set before the first paint), so a script that never ran left a
 * title and nothing else, for good. Astro tells of it only by `astro:hydration-error`, after one retry of its own.
 * The failure goes to the reload path first (chunkReload.ts, by its hand-off event): it reports it and reloads the page
 * once. The notice is for when that declines, or is not there to answer, for a script that hangs, and for a tool that crashes
 * as it starts.
 *
 * ToolPageLayout ships this function as an inline script: it has to work when no shared file does, and the shared script
 * has no room. So it must stay whole: nothing it uses may live outside it.
 */
/** @testSeam */
export function watchToolLoad(doc: Document, win: Window, reload: () => void, signal?: AbortSignal): void {
  const root = doc.documentElement;
  const words: Record<string, [string, string, string]> = {
    en: ["This tool hasn't loaded yet.", 'Your work is still saved on this device.', 'Try again'],
    he: ['הכלי הזה עדיין לא נטען.', 'העבודה שלכם עדיין שמורה במכשיר הזה.', 'לנסות שוב'],
    id: ['Alat ini belum dimuat.', 'Pekerjaan Anda masih tersimpan di perangkat ini.', 'Coba lagi'],
  };
  let notice: HTMLElement | undefined;
  const say = () => {
    const app = doc.getElementById('app');
    if (notice || !app) return;
    const lang = Object.hasOwn(words, root.lang) ? root.lang : 'en';
    const [says, saved, again] = words[lang]!;
    notice = doc.createElement('div');
    notice.setAttribute('role', 'alert');
    notice.lang = lang;
    notice.dir = lang === 'he' ? 'rtl' : 'ltr';
    // The file box's own sheet and desktop height (Dropzone.module.css). `visible`: the page keeps this area out of paint while it restores.
    Object.assign(notice.style, {
      visibility: 'visible', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1.25rem',
      minHeight: 'min(36rem, calc(var(--first-screen, 22rem) - 9rem))', padding: '2rem 1.25rem', textAlign: 'center',
      background: 'var(--color-surface)', borderRadius: 'var(--radius-lg)', boxShadow: 'var(--shadow-md)',
    });
    const line = doc.createElement('p');
    line.textContent = root.hasAttribute('data-draft-hint') ? `${says} ${saved}` : says;
    line.style.margin = '0';
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = again;
    Object.assign(button.style, { padding: '0.75rem 1.5rem', border: '0', borderRadius: 'var(--radius-pill)', background: 'var(--color-primary)', color: 'var(--color-surface)', fontWeight: '600', cursor: 'pointer' });
    button.onclick = reload;
    notice.append(line, button);
    app.style.flexDirection = 'column'; // a waiting tool keeps its room below, not beside
    app.prepend(notice);
  };

  // Only what hides the file box makes a slow script an empty page; without it the box is there to use.
  const slow = setTimeout(() => { if (root.hasAttribute('data-draft-hint')) say(); }, 8000);
  const isTool = (event: Event) => (event.target as Element).parentElement?.id === 'app';
  // Captured: it does not bubble.
  doc.addEventListener('astro:hydrate', (event) => {
    if (!isTool(event)) return;
    clearTimeout(slow);
    if (!notice) return;
    notice.parentElement!.style.flexDirection = '';
    notice.remove();
  }, { capture: true, signal });
  doc.addEventListener('astro:hydration-error', (event) => {
    if (!isTool(event)) return;
    const { error } = (event as CustomEvent<{ error: unknown }>).detail;
    // Astro sets `Component` once the code is there: then the tool crashed, its boundary reported it, and a reload would crash again.
    const loaded = 'Component' in event.target! && Boolean(event.target.Component);
    if (!loaded && !win.dispatchEvent(new CustomEvent('pdkef:chunk-failure', { cancelable: true, detail: { error, onlyThisFileOpen: false } }))) return; // the page is about to reload
    clearTimeout(slow);
    say();
    for (const hides of ['data-draft-hint', 'data-editor-restore', 'data-merge-restore', 'data-handoff-pending']) root.removeAttribute(hides);
    // `display`, not `hidden`: Astro styles astro-island as `display: contents`, which would win.
    (event.target as HTMLElement).style.display = 'none';
  }, { signal });
}

export const toolNotLoadedScript = `(${watchToolLoad.toString()})(document, window, () => location.reload());`;
