/**
 * What a person does on the Redact page before they open a file, said plainly: whether a file was on its way when they
 * came, the parts of the page they reached, the buttons they pressed, and how long the page was in view when they left it. Whether that means "the wrong place" or "had
 * doubts" is for the query on the analytics host to say. Sent as `tool_page_action`, under the page load's id like the page
 * view, so it reads beside where they came from. The fields are in docs/maintenance-telemetry.md.
 */
import { sendToSink } from '#lib/telemetry/analyticsSink.ts';

/** The parts under the first screen, by what marks them in the page (ToolPageLayout.astro). An edition without one never reports it. */
export const PAGE_SECTIONS = {
  in_flight: '[data-redact-story]',
  /** The hoopoe in it, further down than its first words. */
  in_flight_bird: '.rs-bird',
  ratings: '[aria-labelledby="rating-board-heading"]',
  how_it_works: '#how-it-works',
  questions: '[aria-labelledby="questions"]',
  guides: '[aria-labelledby="related-guides-heading"]',
  other_tools: '[aria-labelledby="more-tools-heading"]',
} as const;

export type PageSection = keyof typeof PAGE_SECTIONS;
const SECTIONS = Object.keys(PAGE_SECTIONS) as PageSection[];

/** The first that fits names the press. @testSeam */
export const PAGE_BUTTONS = {
  choose_file: '#app [data-file-input]',
  practice: '[data-practice-open]',
  watch_demo: '[data-video-offer], .rs-watch',
  go_offline: '.rs-switch',
  go_to_tool: '.rs-go',
  browse_ratings: '[aria-labelledby="rating-board-heading"] button',
  open_question: '.faq-item > summary',
  open_link: 'a[href]',
} as const;

type PageButton = keyof typeof PAGE_BUTTONS;
const BUTTONS = Object.keys(PAGE_BUTTONS) as PageButton[];

type PageAction =
  /** `file`: whether one comes by itself, their saved work (`saved`) or from another page of ours (`handoff`), so that a page left before it shows never reads as one where nothing was opened. */
  | { action: 'open_page'; file: 'saved' | 'handoff' | 'none'; first_screen?: string }
  | { action: 'see_section'; section: PageSection }
  /** `question`: its place in the list, from 1. `to`: the page of ours a link opens, or that it leaves the site. */
  | { action: 'press'; button: PageButton; section: PageSection | 'elsewhere'; question?: number; to?: string }
  /** `seen`: whole seconds the page has been in view so far. */
  | { action: 'hide_page'; seen: number }
  | { action: 'show_page' };

/** Only against a runaway loop: no real visit comes near it. @testSeam */
export const MAX_PAGE_ACTIONS = 100;

/** What the page already knew before it was painted (ToolPageLayout.astro). */
export function fileOnItsWay(root = document.documentElement): 'saved' | 'handoff' | 'none' {
  if (root.hasAttribute('data-handoff-pending')) return 'handoff';
  return root.hasAttribute('data-draft-hint') ? 'saved' : 'none';
}

/** The part of the page this element belongs to. */
const sectionOf = (element: Element): PageSection | 'elsewhere' => SECTIONS.find((name) => element.closest(PAGE_SECTIONS[name])) ?? 'elsewhere';

/** What a click on this element says the person did; null when that is nothing asked about. */
export function pressOf(target: Element): PageAction | null {
  for (const button of BUTTONS) {
    const pressed = target.closest(PAGE_BUTTONS[button]);
    if (!pressed) continue;
    const press = { action: 'press', button, section: sectionOf(pressed) } as const;
    if (button === 'open_link') {
      const { origin, pathname } = pressed as HTMLAnchorElement;
      return { ...press, to: origin === location.origin ? pathname : 'other_site' };
    }
    if (button !== 'open_question') return press;
    // Closing an answer is the same press.
    if (pressed.parentElement?.hasAttribute('open')) return null;
    return { ...press, question: [...document.querySelectorAll<Element>(PAGE_BUTTONS.open_question)].indexOf(pressed) + 1 };
  }
  return null;
}

/** One visit's reporter: each part is said once, and nothing waits for it. */
export function createPageLog(): (did: PageAction) => void {
  const reached = new Set<PageSection>();
  let order = 0;
  return (did) => {
    if (order >= MAX_PAGE_ACTIONS || (did.action === 'see_section' && reached.has(did.section))) return;
    if (did.action === 'see_section') reached.add(did.section);
    order += 1;
    sendToSink({ name: 'tool_page_action', properties: { tool: 'redact', ...did, order } });
  };
}
