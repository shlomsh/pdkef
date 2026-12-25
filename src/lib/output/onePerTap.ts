import { reportError } from '../telemetry/errorReport.ts';
import { CodeError } from '../telemetry/diagnosedError.ts';

/* A browser lets a page start one download per tap. Chrome holds the next one back and never says so, so on
   2026-12-23 PDF to Image saved page 1 of 2 while the button said both were saved, and no report could show it.
   What the page can see is itself starting a second download with no tap in between, which is always our bug. */

class SecondDownloadInOneTap extends CodeError {
  constructor() {
    super('SecondDownloadInOneTap', 'A second download started from one tap', { asset: 'ui' });
  }
}

let waitingForTap = false;
const tapped = () => { waitingForTap = false; };

/** Starts a download from code. A second one before the person taps again throws in development and tests, and on
 * the live site is reported while the download goes on. */
export function downloadOnThisTap(start: () => void): void {
  if (waitingForTap) {
    const error = new SecondDownloadInOneTap();
    if (!import.meta.env.PROD) throw error;
    reportError('pdf_tool_run', error, 'second_download');
  }
  start();
  // Armed after `start`, whose own link click is not a tap.
  waitingForTap = true;
  document.addEventListener('click', tapped, { capture: true, once: true });
}
