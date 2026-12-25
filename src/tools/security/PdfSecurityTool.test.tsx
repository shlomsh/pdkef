import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { flushBeforeUpdateReload, setReloadPending } from '#lib/appUpdate/updateHolds.ts';
import { carryOnReload } from '#lib/handoff/carryOnReload.ts';
import { peekHandoff, readRecentFiles } from '#lib/drafts/draftStore.ts';
import { probeEncryption } from '#lib/pdf/pdfEncryption.ts';
import { CHUNK_FAILURE_EVENT } from '#lib/app/chunkFailureHandoff.ts';
import { recentActions } from '#lib/telemetry/actionTrail.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { protectPdf, unlockPdf, UnreadablePdfError } from './lib/security.js';
import { BYTES, UNLOCK_PASSWORD, realFile, useSecurityTool, waitUntil } from './components/securityTool.test-helper.tsx';
import { HeldFile } from '../../test/support/heldFile.ts';
import { mockNativeFileShare } from '../../test/support/mockFileShare.js';

vi.mock('#lib/pdf/pdfEncryption.ts', { spy: true });
vi.mock('./lib/security.js', { spy: true });
vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

// PDK-168: what the last report under {step} carried, so a test can say it names the failure and the file's size band.
const reportedUnder = (step: string) => vi.mocked(reportError).mock.calls.filter(([, , reportedStep]) => reportedStep === step).at(-1)?.[1];

// An engine step failing for one run. A read of the file cannot stand in for it: that is reported as a read.
// oxlint-disable-next-line landmines/no-test-doubles -- Forced: a missing or broken engine chunk cannot be produced with real bytes.
const failCheck = (error: Error) => vi.mocked(probeEncryption).mockRejectedValueOnce(error);
// oxlint-disable-next-line landmines/no-test-doubles -- Forced: a broken engine step cannot be produced with real bytes either.
const failRun = (error: Error) => vi.mocked(unlockPdf).mockRejectedValueOnce(error);

// A real file whose encryption reads as {kind} but whose "%PDF" header is broken, so opening it for real fails.
const withBrokenHeader = (kind: 'needs-password' | 'owner-restricted') => {
  const bytes = BYTES[kind].slice();
  bytes[1] = 0x58;
  return new File([bytes], 'test.pdf', { type: 'application/pdf' });
};

describe('PdfSecurityTool', () => {
  const s = useSecurityTool();

  const submitButtonText = () => s.container.querySelector('button[type="submit"]')?.textContent ?? '';
  const stripText = () => s.container.querySelector('[data-output-heading]')?.textContent ?? '';
  const frameBusy = () => s.container.querySelector('[data-page-frame]')?.getAttribute('aria-busy');
  const downloadReady = () => s.container.querySelector('a[download]') !== null;

  it('sends the page view on load, before any file says unlock or protect, and only once (DEBT-58)', async () => {
    s.mount({ intent: 'unlock' });
    await waitUntil(() => expect(s.harness.usageEvents('tool_page_viewed')).toMatchObject([{ name: 'tool_page_viewed', properties: { tool: 'unlock' } }]));
    await s.load(realFile('open'));
    await s.drain();
    await s.harness.flush();
    expect(s.harness.usageEvents('tool_page_viewed')).toHaveLength(1);
  });

  it('detects encrypted PDF and prompts to unlock', async () => {
    s.mount();
    await s.load(realFile('needs-password'));
    expect(submitButtonText()).toContain('Unlock PDF');
    expect(s.text()).toContain('Enter its password to unlock');
  });

  it('detects unencrypted PDF and prompts to protect', async () => {
    s.mount();
    await s.load(realFile('open'));
    expect(submitButtonText()).toContain('Protect PDF');
    expect(s.text()).toContain('Enter a password to protect it');
  });

  it('shows a read error, no form and no "Checking file" when the check fails', async () => {
    s.mount();
    await s.load(realFile('unreadable', 'broken.pdf'));
    expect(s.container.querySelector('[role="alert"]')?.textContent).toContain('could not be read');
    expect(s.form()).toBeNull();
    expect(s.container.querySelector('[role="status"]')?.textContent).not.toContain('Checking file');
    expect(s.container.querySelector('[role="status"]')?.textContent).toContain('could not be read');
  });

  it('reports a failed encryption check with the file size in a band (PDK-168)', async () => {
    failCheck(new ReferenceError('x is not defined'));
    s.mount();
    await s.load(realFile('open'));
    await s.harness.flush();
    expect(reportedUnder('check_encryption')).toMatchObject({ name: 'UnlockCheckCodeBroke' });
    expect(diagnosisOf(reportedUnder('check_encryption'))?.facts).toMatchObject({ bytes: 'under_1mb', failed_with: 'ReferenceError' });
  });

  it('a file that cannot be read at the pick shows the read error and is reported as a read', async () => {
    const file = realFile('open');
    file.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotReadableError'));
    s.mount();
    await s.load(file);
    await s.harness.flush();
    expect(s.container.querySelector('[role="alert"]')).not.toBeNull();
    expect(reportedUnder('check_encryption')).toMatchObject({ name: 'UnlockSourceFileGone' });
    // The report leaves after a second look at the file: waited for here, or it lands in the next test.
    await waitUntil(() => expect(s.harness.reports()).toMatchObject([{ step: 'source_file_gone' }]));
  });

  it('does not count an unreadable file as a failed operation (DEBT-44)', async () => {
    s.mount();
    await s.load(realFile('unreadable', 'broken.pdf'));
    expect(s.container.querySelector('[role="alert"]')?.textContent).toContain('could not be read');
    await s.harness.flush();
    expect(s.harness.usageEvents('tool_operation_failed')).toEqual([]);
  });

  it('ignores a stale read failure after the file was replaced', async () => {
    const slow = realFile('open', 'slow-broken.pdf');
    const reading = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    slow.arrayBuffer = async () => {
      reading.resolve();
      await gate.promise;
      throw new Error('read died');
    };
    s.mount();
    await s.pick(slow);
    await reading.promise;
    await s.load(realFile('open', 'fine.pdf'));
    await s.confirmReplace();
    await waitUntil(() => expect(submitButtonText()).toContain('Protect PDF'));
    gate.resolve();
    await s.drain();
    expect(s.container.querySelector('[role="alert"]')).toBeNull();
    expect(submitButtonText()).toContain('Protect PDF');
  });

  it('confirms before a replacement closes the file with a password typed', async () => {
    s.mount();
    await s.load(realFile('needs-password'));
    await s.type('hunter2');
    const passwordInput = s.input();

    await s.pick(realFile('needs-password', 'replacement.pdf'));
    await waitUntil(() => expect(s.replaceDialogOpen()).toBe(true));
    const dialog = s.replaceDialog();
    expect(dialog?.open).toBe(true);
    expect(dialog?.textContent).toContain('replacement.pdf');
    expect(dialog?.textContent).toContain('test.pdf');
    expect(dialog?.textContent).toContain('stays in your recent files');

    await s.click(s.dialogButton('Cancel'));
    expect(dialog?.open).toBe(false);
    expect(s.text()).toContain('test.pdf');
    expect(s.text()).not.toContain('replacement.pdf');
    expect(passwordInput?.value).toBe('hunter2');

    await s.pick(realFile('needs-password', 'replacement.pdf'));
    await waitUntil(() => expect(s.replaceDialogOpen()).toBe(true));
    await s.confirmReplace();
    expect(s.text()).toContain('replacement.pdf');
    await waitUntil(() => expect(s.input()?.value).toBe(''));
  });

  it('still asks before replacing when nothing has been entered yet', async () => {
    s.mount();
    await s.load(realFile('needs-password'));
    await s.pick(realFile('needs-password', 'replacement.pdf'));
    await waitUntil(() => expect(s.replaceDialogOpen()).toBe(true));
    expect(s.replaceDialog()?.open).toBe(true);
    expect(s.replaceDialog()?.textContent).toContain('closes test.pdf');
    expect(s.text()).toContain('File "test.pdf" loaded');
  });

  it('handles wrong password during unlock', async () => {
    s.mount();
    await s.load(realFile('needs-password'));
    await s.submitPassword('wrong');
    await waitUntil(() => expect(s.text()).toContain('The password may be incorrect.'));
    expect(s.text()).toContain('The password may be incorrect.');
  });

  it('says a damaged file could not be unlocked, not that the password is wrong', async () => {
    s.mount();
    await s.load(withBrokenHeader('needs-password'));
    await s.submitPassword('whatever');
    await waitUntil(() => expect(s.text()).toContain('This file could not be unlocked. It may be damaged.'));
    expect(s.text()).not.toContain('The password may be incorrect.');
  });

  it('does not count a wrong password as a failed operation', async () => {
    s.mount();
    await s.load(realFile('needs-password'));
    await s.submitPassword('wrong');
    await s.submitPassword('wrong again');
    expect(s.text()).toContain('The password may be incorrect.');
    expect(s.harness.usageEvents('tool_operation_failed')).toEqual([]);
    expect(s.harness.reports()).toEqual([]);
  });

  it('counts a failure that is not the password as failed, and does not blame the file for our own error', async () => {
    s.mount();
    await s.load(realFile('needs-password'));
    failRun(new ReferenceError('x is not defined'));
    await s.submitPassword(UNLOCK_PASSWORD);
    expect(s.text()).toContain('Something went wrong while unlocking this file. Please try again.');
    expect(s.text()).not.toContain('It may be damaged.');
    expect(s.harness.usageEvents('tool_operation_failed')).toMatchObject([{ properties: { tool: 'unlock' } }]);
    expect(s.harness.reports()).toMatchObject([{ area: 'pdf_tool_run', step: 'unlock' }]);
    expect(reportedUnder('unlock')).toMatchObject({ name: 'UnlockCodeBroke' });
    expect(diagnosisOf(reportedUnder('unlock'))?.facts).toMatchObject({ bytes: 'under_1mb', failed_with: 'ReferenceError' });
  });

  // MEM-44: the PDF engine chunk failing to load with no connection is not a bad file.
  describe('the PDF engine could not be fetched', () => {
    const OFFLINE_LINE = "You're offline, and this tool hadn't finished getting ready to work offline. Connect once more, then open the file again.";
    const chunkFailure = () => new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js');
    const alertText = () => s.text();

    it('offline, while checking the file: shows only the offline line and reports nothing', async () => {
      failCheck(chunkFailure());
      s.mount({ isOnline: () => false });
      await s.load(realFile('needs-password'));
      await waitUntil(() => expect(alertText()).toContain(OFFLINE_LINE));
      expect(alertText()).not.toContain('Could not read');
      expect(alertText()).not.toContain('damaged');
      expect(s.harness.reports()).toEqual([]);
    });

    it('offline, while unlocking: shows only the offline line and reports nothing', async () => {
      s.mount({ isOnline: () => false });
      await s.load(realFile('needs-password'));
      failRun(chunkFailure());
      await s.submitPassword(UNLOCK_PASSWORD);
      expect(alertText()).toContain(OFFLINE_LINE);
      expect(alertText()).not.toContain('Something went wrong while unlocking');
      expect(s.harness.reports()).toEqual([]);
    });

    it('offline, a chunk failure wrapped in UnreadablePdfError still shows the offline line', async () => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: unlockPdf wraps pdf-lib's failure in UnreadablePdfError; the wrapped chunk failure cannot be produced with real bytes.
      vi.mocked(unlockPdf).mockRejectedValueOnce(new UnreadablePdfError(new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js')));
      s.mount({ isOnline: () => false });
      await s.load(realFile('needs-password'));
      await s.submitPassword(UNLOCK_PASSWORD);
      expect(alertText()).toContain(OFFLINE_LINE);
      expect(alertText()).not.toContain('may be damaged');
      expect(s.harness.reports()).toEqual([]);
    });

    it('online: the same failure keeps the generic message and is reported', async () => {
      s.mount({ isOnline: () => true });
      await s.load(realFile('needs-password'));
      failRun(chunkFailure());
      await s.submitPassword(UNLOCK_PASSWORD);
      expect(alertText()).toContain('Something went wrong while unlocking this file. Please try again.');
      expect(alertText()).not.toContain(OFFLINE_LINE);
      expect(s.harness.reports()).toMatchObject([{ area: 'pdf_tool_run', step: 'unlock' }]);
    });
  });

  // PDK-134: online, a chunk failure means the page is a stale build; MEM-38's reload path takes it over.
  describe('a stale-build chunk failure, online', () => {
    const CHUNK_MESSAGE = 'Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js';
    const chunkFailure = () => new TypeError(CHUNK_MESSAGE);
    const listener = (accept: boolean) => {
      const target = new EventTarget();
      const calls: Event[] = [];
      target.addEventListener(CHUNK_FAILURE_EVENT, (event) => { calls.push(event); if (accept) event.preventDefault(); });
      return { target, calls };
    };
    const emptyState = () => s.container.querySelector('[role="alert"]') === null && s.form() === null && !s.text().includes('test.pdf');
    it('while checking the file: handed off, back to the empty state, no error, no report', async () => {
      failCheck(chunkFailure());
      const file = realFile('needs-password');
      const l = listener(true);
      s.mount({ isOnline: () => true, chunkFailureTarget: l.target });
      await s.pick(file); // not load(): that waits for an announcement, and the empty state announces nothing
      await waitUntil(() => expect(l.calls).toHaveLength(1));
      await s.drain();
      await s.harness.flush();
      expect(emptyState()).toBe(true);
      expect(s.text()).not.toContain('Could not read');
      expect(s.harness.reports()).toEqual([]);
    });

    // PDK-158: the reload the hand-off starts must not lose the file that was just picked.
    describe('the picked file and the reload', () => {
      // The carry is per page (module state), and a test page never leaves: let go between tests.
      afterEach(() => { setReloadPending(false); carryOnReload('unlock', null); });
      const failOnceThenRead = (name: string) => {
        failCheck(chunkFailure());
        return realFile('needs-password', name);
      };
      const reloadingListener = () => {
        const target = new EventTarget();
        target.addEventListener(CHUNK_FAILURE_EVENT, (event) => { event.preventDefault(); setReloadPending(true); });
        return target;
      };

      it('a chunk failure on a fresh pick carries the file through the reload (PDK-158)', async () => {
        s.mount({ isOnline: () => true, chunkFailureTarget: reloadingListener() });
        await s.pick(failOnceThenRead('deed.pdf'));
        await waitUntil(() => expect(emptyState()).toBe(true));
        await s.drain();
        await flushBeforeUpdateReload();
        expect(await peekHandoff('unlock')).toMatchObject({ fileName: 'deed.pdf', unopened: true });
        expect(readRecentFiles()).toEqual([]);

        act(() => { render(null, s.container); });
        setReloadPending(false);
        s.mount({ isOnline: () => true });
        await waitUntil(() => expect(s.text()).toContain('deed.pdf'));
      });

      it('a newer pick is carried instead of the older one', async () => {
        s.mount({ isOnline: () => true });
        await s.load(realFile('needs-password', 'first.pdf'));
        await s.load(realFile('needs-password', 'lease.pdf'));
        await s.confirmReplace();
        await waitUntil(() => expect(s.text()).toContain('lease.pdf'));
        await flushBeforeUpdateReload();
        expect(await peekHandoff('unlock')).toMatchObject({ fileName: 'lease.pdf', unopened: true });
      });
    });

    it('while checking the file: the listener declines, so the read error shows as before', async () => {
      failCheck(chunkFailure());
      const file = realFile('needs-password');
      const l = listener(false);
      s.mount({ isOnline: () => true, chunkFailureTarget: l.target });
      await s.load(file);
      await waitUntil(() => expect(s.container.querySelector('[role="alert"]')).not.toBeNull());
      expect(l.calls).toHaveLength(1);
      await s.harness.flush();
      expect(s.harness.reports()).toMatchObject([{ area: 'pdf_tool_run', step: 'check_encryption' }]);
    });

    it('while unlocking: handed off, back to the empty state, no error, no report', async () => {
      const l = listener(true);
      s.mount({ isOnline: () => true, chunkFailureTarget: l.target });
      await s.load(realFile('needs-password'));
      failRun(chunkFailure());
      await s.submitPassword(UNLOCK_PASSWORD);
      expect(l.calls).toHaveLength(1);
      expect(emptyState()).toBe(true);
      expect(s.text()).not.toContain('Something went wrong while unlocking');
      expect(s.harness.reports()).toEqual([]);
    });

    it('while unlocking, wrapped in UnreadablePdfError: handed off the same way', async () => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: unlockPdf wraps pdf-lib's failure in UnreadablePdfError; the wrapped chunk failure cannot be produced with real bytes.
      vi.mocked(unlockPdf).mockRejectedValueOnce(new UnreadablePdfError(new TypeError(CHUNK_MESSAGE)));
      const l = listener(true);
      s.mount({ isOnline: () => true, chunkFailureTarget: l.target });
      await s.load(realFile('needs-password'));
      await s.submitPassword(UNLOCK_PASSWORD);
      expect(l.calls).toHaveLength(1);
      expect(emptyState()).toBe(true);
      expect(s.harness.reports()).toEqual([]);
    });

    it('while unlocking: the listener declines, so the generic error shows and is reported as before', async () => {
      const l = listener(false);
      s.mount({ isOnline: () => true, chunkFailureTarget: l.target });
      await s.load(realFile('needs-password'));
      failRun(chunkFailure());
      await s.submitPassword(UNLOCK_PASSWORD);
      expect(l.calls).toHaveLength(1);
      expect(s.text()).toContain('Something went wrong while unlocking this file. Please try again.');
      expect(s.harness.reports()).toMatchObject([{ area: 'pdf_tool_run', step: 'unlock' }]);
    });

    it('a wrong password never reaches the listener', async () => {
      const l = listener(true);
      s.mount({ isOnline: () => true, chunkFailureTarget: l.target });
      await s.load(realFile('needs-password'));
      await s.submitPassword('not-the-password');
      expect(s.text()).toContain('incorrect');
      expect(l.calls).toHaveLength(0);
    });

    it('a damaged file never reaches the listener', async () => {
      const l = listener(true);
      s.mount({ isOnline: () => true, chunkFailureTarget: l.target });
      await s.load(withBrokenHeader('needs-password'));
      await s.submitPassword('whatever');
      expect(s.text()).toContain('damaged');
      expect(l.calls).toHaveLength(0);
    });

    it('offline: the offline line, and the listener is not called', async () => {
      const l = listener(true);
      s.mount({ isOnline: () => false, chunkFailureTarget: l.target });
      await s.load(realFile('needs-password'));
      failRun(chunkFailure());
      await s.submitPassword(UNLOCK_PASSWORD);
      expect(s.text()).toContain("You're offline");
      expect(l.calls).toHaveLength(0);
      expect(s.harness.reports()).toEqual([]);
    });
  });

  it('reports what made a file unreadable, not the wrapper that says so', async () => {
    const prepare = Error.prepareStackTrace;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the reported stack is read through the engine's own prepareStackTrace, the one hook for the stack's text.
    Error.prepareStackTrace = (error) => `${error.name}: ${error.message}\n    at run (https://pdkef.com/_astro/${error.constructor.name}.js:1:1)`;
    try {
      s.mount();
      await s.load(withBrokenHeader('needs-password'));
      await s.submitPassword('whatever');
      expect(s.text()).toContain('This file could not be unlocked. It may be damaged.');
      expect(s.harness.reports()).toMatchObject([{ area: 'pdf_tool_run', step: 'unlock', name: 'UnlockOpenFailed' }]);
      expect((reportedUnder('unlock') as Error).cause).toMatchObject({ name: 'MissingPDFHeaderError' });
    } finally {
      Error.prepareStackTrace = prepare;
    }
  });

  it('still asks for the password of a file that needs one, and tells wrong from right', async () => {
    s.mount();
    await s.pick(realFile('needs-password'));
    await waitUntil(() => expect(s.text()).toContain('Enter its password to unlock'));
    expect(s.container.querySelector('[data-processing]')).toBeNull();
    expect(downloadReady()).toBe(false);

    await s.submitPassword('wrong');
    await waitUntil(() => expect(s.text()).toContain('The password may be incorrect.'));

    await s.submitPassword(UNLOCK_PASSWORD);
    await waitUntil(() => expect(downloadReady()).toBe(true));
    expect(s.text()).not.toContain('The password may be incorrect.');
    expect(s.container.querySelector('[data-processing]')).toBeNull();
    expect(await s.outputProtection()).toBe('open');
  });

  describe('a file replaced mid-flight (DEBT-18)', () => {
    it('keeps the mode of the file that is actually loaded', async () => {
      const first = new HeldFile(BYTES['needs-password'], 'big-encrypted.pdf');
      s.mount();
      await s.pick(first);
      await first.started;
      expect(s.form()).toBeNull();

      await s.load(realFile('open', 'small-plain.pdf'));
      await s.confirmReplace();
      await waitUntil(() => expect(submitButtonText()).toContain('Protect PDF'));
      const checksBefore = vi.mocked(probeEncryption).mock.results.length;

      first.release();
      await first.arrayBuffer();
      await s.drain();
      expect(probeEncryption).toHaveBeenCalledTimes(checksBefore + 1);
      await vi.mocked(probeEncryption).mock.results[checksBefore].value;
      await s.drain();

      expect(submitButtonText()).toContain('Protect PDF');
      expect(s.text()).toContain('Enter a password to protect it');
    });

    it('never writes the replaced file\'s bytes under the new file\'s name', async () => {
      const nativeShare = mockNativeFileShare();
      const first = new HeldFile(BYTES.open, 'first.pdf', { held: false });
      s.mount();
      await s.load(first);
      await waitUntil(() => expect(frameBusy()).toBeNull());
      first.hold();
      const protectsBefore = vi.mocked(protectPdf).mock.results.length;
      await s.type('secret');
      await act(async () => { s.form()?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
      await first.started;

      await s.load(realFile('open', 'second.pdf'));
      await s.confirmReplace();

      first.release();
      await vi.mocked(protectPdf).mock.results[protectsBefore].value;
      await s.drain();
      await waitUntil(() => expect(s.container.querySelector('[data-processing]')).toBeNull());
      await s.harness.flush();

      expect(s.text()).toContain('second.pdf');
      expect(downloadReady()).toBe(false);
      expect(s.buttonByText('Share')).toBeUndefined();
      await s.submitPassword('secret');
      await waitUntil(() => expect(s.buttonByText('Share')).not.toBeUndefined());
      nativeShare.restore();
    });
  });

  it('records add and export by name only; the password never reaches the trail', async () => {
    s.mount();
    await s.load(realFile('open', 'private_name.pdf'));
    await s.submitPassword('hunter2-secret');
    expect(recentActions()).toEqual(['add_files', 'export']);
    expect(JSON.stringify(recentActions())).not.toMatch(/hunter2|private_name/);
  });

  describe('the strip while loading or failing (HERO-07 review)', () => {
    it('keeps the file name and Replace when the file cannot be read', async () => {
      s.mount();
      await s.load(realFile('unreadable', 'broken.pdf'));
      expect(stripText()).toContain('broken.pdf');
      expect(s.buttons().some((button) => /Replace/.test(button.textContent ?? ''))).toBe(true);
      expect(s.container.querySelector('[role="alert"]')).not.toBeNull();
    });

    it('shows the file name, a Checking tag and a busy frame while the encryption check is pending', async () => {
      const slow = new HeldFile(BYTES.open, 'slow.pdf');
      s.mount();
      await s.pick(slow);
      await slow.started;
      expect(stripText()).toContain('slow.pdf');
      expect(s.tag()).toBe('Checking');
      expect(s.announced()).toContain('Checking file "slow.pdf"');
      expect(frameBusy()).toBe('true');
      slow.release();
      await waitUntil(() => expect(s.announced()).not.toContain('Checking file'));
    });
  });
});

describe('PdfSecurityTool output name, order and empty password', () => {
  const s = useSecurityTool();
  const heading = () => s.container.querySelector('[data-output-heading]');

  it.each([['needs-password', 'Unlock PDF', 'Enter the PDF\'s password first.'], ['open', 'Protect PDF', 'Enter a new password first.']] as const)(
    '%s: the button is never dead: pressed with no password it focuses the field and says what is missing', async (kind, label, missing) => {
      s.mount();
      await s.load(realFile(kind));
      const button = s.buttonByText(label) as HTMLButtonElement;
      expect(button.disabled).toBe(false);
      s.input()!.blur();
      await s.submit();
      expect(document.activeElement).toBe(s.input());
      expect(s.input()!.getAttribute('aria-invalid')).toBe('true');
      expect(s.container.querySelector('[data-password-missing]')?.textContent).toBe(missing);
      expect(s.announced()).toBe(missing);
      await s.type('a');
      expect(s.container.querySelector('[data-password-missing]')).toBeNull();
      expect(s.input()!.getAttribute('aria-invalid')).toBeNull();
    });

  it('names the output above the preview, and a new name is what Download saves it as', async () => {
    s.mount();
    await s.load(realFile('needs-password', 'lease.pdf'));
    expect(heading()!.textContent).toContain('lease_unlocked.pdf');
    const name = heading()!.querySelector<HTMLElement>('[aria-label^="Output file name"]')!;
    await act(async () => { name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    await act(async () => { name.textContent = 'open copy'; name.dispatchEvent(new FocusEvent('blur')); });
    await s.submitPassword(UNLOCK_PASSWORD);
    expect(s.railDownload()!.getAttribute('download')).toBe('open copy.pdf');
  });

  it('has no file card, and ends on the quiet Replace file line', async () => {
    s.mount();
    await s.load(realFile('open'));
    expect(s.container.querySelector('[data-tool-shell]')).toBeNull();
    const layout = s.container.querySelector('[data-fills-stage]')!;
    expect(layout.lastElementChild?.querySelector('[data-replace-line]')).not.toBeNull();
    await s.click(layout.querySelector<HTMLButtonElement>('[data-replace-line] button'));
    expect(heading()).not.toBeNull();
  });
});
