// The FAQ section's heading: it names the tool a page is about, so the heading
// carries a search phrase, and says something general where there is no tool.
import { contentPages } from '../data/contentPages.js';
import { toolsBySlug } from '../data/tools.js';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { getToolCardCopy } from './cardMessages';
import type { DocumentationShellMessages } from './documentationMessages';

type FaqMessages = Pick<DocumentationShellMessages, 'faqHeading' | 'toolFaqHeading'>;

export function toolFaqHeading(messages: FaqMessages, locale: string, slug: string): string {
  const tool = getToolCardCopy(locale, slug)?.title ?? (toolsBySlug as Record<string, { gridTitle: string }>)[slug].gridTitle;
  return formatMessage(messages.toolFaqHeading, { tool });
}

// Guides about the whole suite. Their hub only says where the card sits, so it
// must not name the questions.
const SUITE_GUIDES = new Set(['pdf-tools-without-uploading', 'ilovepdf-smallpdf-alternative']);

export function guideFaqHeading(messages: FaqMessages, locale: string, pageId: string): string {
  if (SUITE_GUIDES.has(pageId)) return messages.faqHeading;
  const hub = contentPages.find((page) => page.href === `/${pageId}/`)?.hub;
  return hub ? toolFaqHeading(messages, locale, hub) : messages.faqHeading;
}
