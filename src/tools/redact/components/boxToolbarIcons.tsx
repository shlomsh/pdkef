/* PDK-304: on a phone these two stand without their words, so each draws what it does to the mark. */

/* A mark and its copy beside it. No page is drawn, so it does not read as the one below. */
export function DuplicateMarkIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="2" y="4" width="15" height="7" rx="1.5" fill="currentColor" stroke="none" />
      <rect x="8" y="14" width="13" height="5" rx="1" />
    </svg>
  );
}

/* A stack of pages with the mark on it. */
export function MarkOnAllPagesIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3" y="6" width="13" height="16" rx="2" />
      <path d="M8 2h10a3 3 0 0 1 3 3v12" />
      <rect x="6" y="13" width="7" height="5" rx="1" fill="currentColor" stroke="none" />
    </svg>
  );
}
