/**
 * PDK-290: Google Translate's copy of the site (`*.translate.goog`) adds a `<base>` pointing back here, so the
 * PDF reader and the styles come from another origin, our CSP refuses them and every file "may be damaged".
 * Say so, take the tool away and link to the real page. Styles may be refused there, so the notice is plain
 * HTML at the top of the page, and anything set on an element is set through `style`, which the CSP allows.
 * The copy's address says which language the person asked Google for (`_x_tr_tl`, Hebrew as `iw`): the notice
 * speaks it, and links to our own page in it where the page's `hreflang` links name one.
 * `display`, not `hidden`, hides the tool: Astro styles astro-island as `display: contents`, which would win.
 *
 * BaseLayout ships this function as an inline script (the shared script has no room), so it must stay whole:
 * nothing it uses may live outside it.
 */
/** @testSeam */
export function showTranslatedCopyNotice(doc: Document, at: Pick<Location, 'hostname' | 'pathname' | 'search'>): void {
  if (!at.hostname.endsWith('.translate.goog')) return;
  const tools = doc.querySelectorAll<HTMLElement>('astro-island');
  if (tools.length === 0) return;
  for (const tool of tools) tool.style.display = 'none';

  const words: Record<string, [string, string]> = {
    en: ["This tool doesn't work inside Google Translate.", 'Open it on pdkef.com'],
    he: ['הכלי הזה לא עובד בתוך Google Translate.', 'לפתוח אותו ב-pdkef.com'],
    id: ['Alat ini tidak berfungsi di dalam Google Terjemahan.', 'Buka di pdkef.com'],
  };
  const asked = new URLSearchParams(at.search).get('_x_tr_tl') ?? '';
  const theirs = asked === 'iw' ? 'he' : asked;
  const lang = Object.hasOwn(words, theirs) ? theirs : doc.documentElement.lang;
  const [says, open] = words[lang] ?? words.en!;
  const version = Object.hasOwn(words, theirs) ? doc.querySelector<HTMLLinkElement>(`link[rel="alternate"][hreflang="${theirs}"]`) : null;
  const notice = doc.createElement('div');
  notice.setAttribute('role', 'alert');
  notice.lang = lang;
  notice.dir = lang === 'he' ? 'rtl' : 'ltr';
  Object.assign(notice.style, { padding: '1rem', textAlign: 'center', fontSize: '1.125rem' });
  const link = doc.createElement('a');
  link.href = `https://pdkef.com${version ? new URL(version.href).pathname : at.pathname}`;
  link.textContent = open;
  // A button by inline styles and system colours: our stylesheets and their tokens may be refused here.
  Object.assign(link.style, { display: 'inline-block', marginTop: '0.75rem', padding: '0.75rem 1.5rem', borderRadius: '999px', background: 'LinkText', color: 'Canvas', fontWeight: '600', textDecoration: 'none' });
  const line = doc.createElement('div');
  line.textContent = says;
  notice.append(line, link);
  doc.body.prepend(notice);
}

export const translatedCopyScript = `(${showTranslatedCopyNotice.toString()})(document, location);`;
