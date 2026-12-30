import type { ComponentChildren } from 'preact';
import FeedbackInError from './feedback/FeedbackInError.tsx';
import pdfToolStyles from './PdfTool.module.css';

/**
 * The alert box a tool shows after a failed operation: same icon and wrapper
 * everywhere, only the lead-in phrase and the explanation differ per tool
 * (and per failure - Security switches text on WrongPasswordError).
 * An empty title shows the explanation alone (MEM-44's offline line is one sentence). Under a title the person can
 * tell the team (PDK-299); `ownFault` leaves that out where they only have to type or choose something again, and `job` says it was the
 * tool's own job that failed, so a second one invites them to.
 */
export default function ErrorMessage({ title = "That didn't work.", fullWidth, ownFault, job = false, children }: { title?: string; fullWidth?: boolean; ownFault?: boolean; job?: boolean; children?: ComponentChildren }) {
  const className = fullWidth
    ? `${pdfToolStyles['error-message']} ${pdfToolStyles['error-message--full-width']}`
    : pdfToolStyles['error-message'];
  return (
    <div class={className} role="alert">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8" />
        <path d="M12 8v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        <circle cx="12" cy="16" r="1" fill="currentColor" />
      </svg>
      <span>
        {title ? <><strong>{title}</strong> </> : null}{children}
        {title && !ownFault ? <FeedbackInError job={job} /> : null}
      </span>
    </div>
  );
}
