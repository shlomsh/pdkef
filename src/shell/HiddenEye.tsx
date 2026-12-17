/** The eye the page grid and the full-screen page view share: open on a
 * Show button, crossed out on a Hide button and over a hidden page. */
export function EyeIcon({ open, size }: { open: boolean; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      {open ? (
        <>
          <path d="M2.1 12a10.8 10.8 0 0 1 19.8 0 10.8 10.8 0 0 1-19.8 0Z" />
          <circle cx="12" cy="12" r="3" />
        </>
      ) : (
        <>
          <path d="m3 3 18 18" />
          <path d="M10.7 5.1A10.7 10.7 0 0 1 12 5c4.2 0 7.8 2.6 9.5 7a11.6 11.6 0 0 1-1.2 2.2" />
          <path d="M6.7 6.7A11.4 11.4 0 0 0 2.5 12c1.7 4.4 5.3 7 9.5 7 1.5 0 3-.4 4.3-1" />
          <path d="M14.1 14.1a3 3 0 0 1-4.2-4.2" />
        </>
      )}
    </svg>
  );
}

/** Over a hidden page (Shlomi, 2026-12-17): the page itself says it is left
 * out, dimmed with a crossed-out eye, in the grid and the large view alike. */
export function HiddenMark({ className, size }: { className: string; size: number }) {
  return (
    <span class={className} data-hidden-mark aria-hidden="true">
      <EyeIcon open={false} size={size} />
    </span>
  );
}
