/**
 * Which tool a page path is. Import-light on purpose: both the PDF open path and the offline dead-end
 * reports use it, and the build puts it in `site` (SITE_FOLDED, astro.config.mjs).
 */
import { TOOL_PAGES, type ToolId } from './toolIds.ts';

/**
 * The island a page path mounts, in any language edition (`/sign/`, `/he/sign/`, `/prs-af/redact/`); undefined off
 * a tool page.
 * @testSeam
 */
export function toolIdForPath(pathname: string): ToolId | undefined {
  const slug = /^\/(?:[a-z]{2,3}(?:-[a-z]{2,4})?\/)?([^/]+)\/?$/.exec(pathname)?.[1];
  return TOOL_PAGES.find((p) => p.slug === slug)?.id;
}

/** A path as a value off a closed list, for `offline_dead_end` (PDK-287): the tool, `home` (any language's), or `other`. */
export const deadEndPage = (pathname: string): ToolId | 'home' | 'other' =>
  /^\/(?:(?:[a-z]{2}|fil|[a-z]{2,3}-[a-z]{2,4})\/)?$/.test(pathname) ? 'home' : toolIdForPath(pathname) ?? 'other';
