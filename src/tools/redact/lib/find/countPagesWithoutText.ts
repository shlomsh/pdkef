/** PDK-183: pages Find has read and can't search: no text, or only whitespace. */
export function countPagesWithoutText(pages: readonly { text: { text: string } }[]): number {
  return pages.filter((page) => page.text.text.trim() === '').length;
}
