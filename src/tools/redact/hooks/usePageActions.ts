import { useEffect } from 'preact/hooks';
import { firstScreen } from '#lib/telemetry/firstScreen.ts';
import { createPageLog, fileOnItsWay, PAGE_SECTIONS, pressOf, type PageSection } from '../lib/pageActions.ts';

/**
 * Says what happens on the page until a file is open in it; from then on the file's own events tell the rest
 * (useLeftReport.ts, actionLog.ts). A part counts as reached once it is in the top half of the window.
 */
export default function usePageActions(hasFile: boolean): void {
  useEffect(() => {
    if (hasFile) return undefined;
    const log = createPageLog();
    log({ action: 'open_page', file: fileOnItsWay(), ...firstScreen() });

    const parts = new Map<Element, PageSection>();
    const reached = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        reached?.unobserve(target);
        log({ action: 'see_section', section: parts.get(target)! });
      }
    }, { rootMargin: '0px 0px -50% 0px' }) : undefined;
    for (const section of Object.keys(PAGE_SECTIONS) as PageSection[]) {
      const part = document.querySelector(PAGE_SECTIONS[section]);
      if (!part) continue;
      parts.set(part, section);
      reached?.observe(part);
    }

    const onClick = ({ target }: Event) => {
      const did = target instanceof Element && pressOf(target);
      if (did) log(did);
    };

    let seenMs = 0;
    let shownAt = document.visibilityState === 'hidden' ? null : performance.now();
    const onVisibility = () => {
      if (document.visibilityState !== 'hidden') {
        if (shownAt !== null) return;
        shownAt = performance.now();
        log({ action: 'show_page' });
        return;
      }
      if (shownAt === null) return;
      seenMs += performance.now() - shownAt;
      shownAt = null;
      log({ action: 'hide_page', seen: Math.round(seenMs / 1000) });
    };

    // Before the page's own listeners, which may open the answer or take the button away.
    document.addEventListener('click', onClick, true);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      reached?.disconnect();
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [hasFile]);
}
