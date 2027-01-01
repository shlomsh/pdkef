/**
 * What a tool's page view says of how the visit began, under the id made for that page load alone: `came_from`, a name off the list below, `first_page`, our own
 * page, and `language`, the browser's first language without its country. Never the address of the site that led here,
 * nor a word searched there, even where a site passes it on: people search for names.
 */
import { VISIT_SOURCE_SHAPES, type VisitSource } from './usageEventSchema.ts';
import { noteVisitStart, VISIT_START_KEY, type VisitStart } from './visitStart.ts';

/** Sites that go by the name in their own address; Yahoo and Brave only where they search. */
const BRANDS = 'bing|duckduckgo|yandex|baidu|ecosia|chatgpt|perplexity|claude|facebook|instagram|linkedin|reddit|youtube|tiktok|github|whatsapp';
const BRAND = new RegExp(`(?:^|\\.)(?:(${BRANDS})|search\\.(yahoo|brave))\\.(?:com|org|ai|[a-z]{2}|com?\\.[a-z]{2})$`);
/** The ones that do not. A file opened from Google Drive is not a search; an app on Android gives its own name as the host. */
const HOSTS: Readonly<Record<string, string>> = {
  'drive.google.com': 'google_drive',
  'mail.google.com': 'gmail',
  'com.google.android.gm': 'gmail',
  'gemini.google.com': 'gemini',
  'com.google.android.googlequicksearchbox': 'google',
  'copilot.microsoft.com': 'copilot',
  'chat.openai.com': 'chatgpt',
  'x.com': 'x',
  'twitter.com': 'x',
  't.co': 'x',
};

/** @testSeam */
export function sourceFor(referrer: string): string {
  if (!referrer) return 'direct';
  const host = /^[a-z-]+:\/\/(?:www\.)?([\w.-]+)/.exec(referrer)?.[1] ?? '';
  if (Object.hasOwn(HOSTS, host)) return HOSTS[host];
  if (/^google\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(host)) return 'google';
  const brand = BRAND.exec(host);
  return brand?.[1] ?? brand?.[2] ?? 'other';
}

/** @testSeam */
export function languageFor(tag: string | undefined): string | undefined {
  try {
    // Intl also turns the old codes some Android phones still give (`iw`, `in`) into today's.
    return tag ? new Intl.Locale(tag).language : undefined;
  } catch {
    // expected: a browser with an odd language setting goes without
    return undefined;
  }
}

/** The referrer and page noted in this tab, or null when it began in another tab or nothing could be kept. */
function visitStart(): VisitStart | null {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(VISIT_START_KEY) ?? 'null');
    return Array.isArray(kept) && typeof kept[0] === 'string' && typeof kept[1] === 'string' ? [kept[0], kept[1]] : null;
  } catch {
    // expected: blocked storage or a damaged value is the same as none
    return null;
  }
}

/** As fields to spread. `came_from` is `unknown`, with no `first_page`, when the visit began in another tab or its start could not be kept. */
export function visitSource(referrer = document.referrer): VisitSource {
  const start = noteVisitStart(referrer) ?? visitStart();
  const language = languageFor(navigator.language);
  return {
    came_from: start ? sourceFor(start[0]) : 'unknown',
    ...(start && VISIT_SOURCE_SHAPES.first_page.test(start[1]) ? { first_page: start[1] } : {}),
    ...(language ? { language } : {}),
  };
}
