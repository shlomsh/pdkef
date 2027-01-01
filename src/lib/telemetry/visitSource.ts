/**
 * What `tool_visitor`'s `viewed` says of how a visit began: `came_from`, a name off the list below, `first_page`, our own
 * page, and `language`, the browser's first language without its country. Never the address of the site that led here,
 * nor a word searched there, even where a site passes it on: people search for names.
 */
import { noteVisitStart, visitStart } from './visitStart.ts';

/** The site's name by its host. Exact where a company has several: a file opened from Google Drive is not a search. */
const SITES: readonly (readonly [name: string, host: RegExp])[] = [
  ['google', /^(www\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/],
  ['google_drive', /^drive\.google\.com$/],
  ['gmail', /^mail\.google\.com$/],
  ['gemini', /^gemini\.google\.com$/],
  ['bing', /^(www\.|cn\.)?bing\.com$/],
  ['copilot', /^copilot\.microsoft\.com$/],
  ['duckduckgo', /^(\w+\.)?duckduckgo\.com$/],
  ['yahoo', /(^|\.)search\.yahoo\.(com|co\.jp)$/],
  ['yandex', /^(www\.)?(yandex\.[a-z]{2,3}(\.[a-z]{2})?|ya\.ru)$/],
  ['baidu', /^(www|m)\.baidu\.com$/],
  ['brave', /^search\.brave\.com$/],
  ['ecosia', /^www\.ecosia\.org$/],
  ['chatgpt', /^(chatgpt\.com|chat\.openai\.com)$/],
  ['perplexity', /^(www\.)?perplexity\.ai$/],
  ['claude', /^claude\.ai$/],
  ['facebook', /(^|\.)facebook\.com$/],
  ['instagram', /(^|\.)instagram\.com$/],
  ['x', /^((www\.)?(x|twitter)\.com|t\.co)$/],
  ['linkedin', /(^|\.)linkedin\.com$/],
  ['reddit', /(^|\.)reddit\.com$/],
  ['youtube', /(^|\.)youtube\.com$/],
  ['tiktok', /(^|\.)tiktok\.com$/],
  ['github', /^github\.com$/],
  ['whatsapp', /(^|\.)whatsapp\.com$/],
];
/** Apps on Android give their own name as the host of an `android-app://` address. */
const APPS: Readonly<Record<string, string>> = {
  'com.google.android.googlequicksearchbox': 'google',
  'com.google.android.gm': 'gmail',
};

/** @testSeam */
export function sourceFor(referrer: string): string {
  if (!referrer) return 'direct';
  const app = /^android-app:\/\/([\w.]+)/.exec(referrer)?.[1];
  if (app) return Object.hasOwn(APPS, app) ? APPS[app] : 'other';
  try {
    const { hostname } = new URL(referrer);
    return SITES.find(([, host]) => host.test(hostname))?.[0] ?? 'other';
  } catch {
    // expected: an address that cannot be read is just "other"
    return 'other';
  }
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

const PAGE = /^\/[a-z0-9/-]{0,80}$/;

/** As fields to spread. `came_from` is `unknown`, with no `first_page`, when the visit began in another tab. */
export function visitSource(referrer = document.referrer): { came_from: string; first_page?: string; language?: string } {
  noteVisitStart(referrer);
  const start = visitStart();
  const language = languageFor(navigator.language);
  return {
    came_from: start ? sourceFor(start[0]) : 'unknown',
    ...(start && PAGE.test(start[1]) ? { first_page: start[1] } : {}),
    ...(language ? { language } : {}),
  };
}
