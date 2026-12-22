import { useEffect, useState } from 'preact/hooks';
import { getStickyToolShellRect } from '#editor-ui/hooks/visualViewportClamp.ts';

/** The check counts as on screen once it starts in the upper two thirds of the window: its findings come after a line or two of text. */
const SEEN = '0px 0px -33% 0px';
/** The message steps aside for the check, but never from under the focus: a keyboard would be sent back to the top of the page. */
const focusInMessage = () => Boolean(document.activeElement?.closest('[data-redact-done-strip]'));

/**
 * PDK-185: the check section under the pages, for the Saved message that points at it: whether it is on screen, and
 * the way there. With no section (nothing checked, or the check did not run) it is never in view.
 */
export default function useCheckInView() {
  const [section, setSection] = useState<HTMLElement | null>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!section) return;
    const seen = new IntersectionObserver((entries) => setInView(entries[entries.length - 1]!.isIntersecting && !focusInMessage()), { rootMargin: SEEN });
    seen.observe(section);
    return () => { seen.disconnect(); setInView(false); };
  }, [section]);

  return {
    ref: setSection,
    inView,
    /** Stops below the sticky toolbar card, measured now: the find bar and a narrow phone both make it much taller. The focus goes along, so Tab carries on from there. */
    show: () => {
      if (!section) return;
      section.style.scrollMarginTop = `calc(${getStickyToolShellRect()?.height ?? 0}px + 2rem)`;
      section.focus({ preventScroll: true });
      section.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    },
  };
}
