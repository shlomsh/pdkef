import { useRef, useState } from 'preact/hooks';
import { protectPdf, ProtectFailed, unlockPdf, UnlockFailed, unreadablePick, unsupportedEncryption, WrongPasswordError } from './lib/security.js';
import { isPdfFile } from '#lib/handoff/fileKind.js';
import { probeEncryption } from '#lib/pdf/pdfEncryption.ts';
import { classifyOpenFailure, describeRunFailure } from './lib/openFailure.ts';
import { isOfflineEngineFailure } from '#lib/pdf/offlineEngineFailure.ts';
import { englishShellMessages, type ShellMessages } from '#shell/shellMessages.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { readPickedFile } from '#lib/files/readPickedFile.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { useObjectUrls } from '#lib/output/useObjectUrls.js';
import BasePdfTool from '#shell/BasePdfTool.tsx';
import { withIslandBoundary } from '#lib/telemetry/IslandErrorBoundary.tsx';
import UnlockVerb from './verb/UnlockVerb.tsx';
import PagePreview from './components/PagePreview.tsx';
import SecurityActions, { SecurityPhoneBar, SubmitButton, returnToolOf } from './components/SecurityActions.tsx';
import { planPreview, placeholderPlan } from './lib/previewPlan.js';
import ReplaceFileLine from '#shell/pageWorkspace/ReplaceFileLine.tsx';
import OutputName from '#shell/OutputName.tsx';
import { workspaceStyles } from '#shell/pageWorkspace/PageWorkspace.tsx';
import styles from './PdfSecurityTool.module.css';
import layoutStyles from '#shell/loadedLayout.module.css';
import { formatFileSize, isolateLtr } from '#lib/text/format.js';
import ErrorMessage from '#shell/ErrorMessage.tsx';
import { useDownloadFlow } from '#shell/pageWorkspace/useDownloadFlow.ts';
import { useHoldUpdate } from '#lib/hooks/useHoldUpdate.ts';
import { useLatestRun } from '#lib/hooks/useLatestRun.ts';
import { describeFile } from '#lib/text/format.js';
import { useHandoffIntake } from '#lib/handoff/useHandoffIntake.ts';
import { carryOnReload } from '#lib/handoff/carryOnReload.ts';
import { outputFileName } from './lib/outputName.ts';
import { englishSecurityMessages, type SecurityMessages } from './messages.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';

/**
 * How to show a failed unlock or protect, and the error to report for it, if any. `kind` is null when a newer file
 * has replaced this one, so nothing is shown. That is still a failure, so it is still reported.
 */
function judgeRunFailure(err: unknown, run: { sourceMode: string; bytes: number; current: boolean; isOnline: () => boolean; target?: EventTarget }) {
  const { sourceMode, bytes, current, isOnline, target } = run;
  const wrongPassword = err instanceof WrongPasswordError;
  // What security.js threw carries the named error underneath.
  const named = (superseded: boolean) => documentFailed(sourceMode === 'unlock' ? 'Unlock' : 'Protect',
    err instanceof ProtectFailed || err instanceof UnlockFailed ? err.cause ?? err : err,
    { bytes, pages: 'unknown', ...(superseded ? { superseded } : {}) });
  if (!current) return { kind: null, report: !wrongPassword && !isOfflineEngineFailure(err, isOnline()) ? named(true) : null };
  const kind = classifyOpenFailure(err, { online: isOnline(), target });
  return { kind, report: !wrongPassword && kind === 'error' ? named(false) : null };
}

/** The error to report for a failed encryption check. `bytes` is null when the read itself failed. */
async function checkFailure(err: unknown, tool: 'Protect' | 'Unlock', bytes: ArrayBuffer | null, size: number) {
  // pdf.js answers an encryption it does not know with UnknownErrorException.
  const unsupported = bytes && (err as Error)?.name === 'UnknownErrorException' ? await unsupportedEncryption(err, new Uint8Array(bytes)) : null;
  return unsupported ?? documentFailed(`${tool}Check`, err, { bytes: size, pages: 'unknown' });
}

/** The download flow's four lines for the mode in hand. */
const flowMessages = (t: SecurityMessages, unlocked: boolean) => ({
  ready: unlocked ? t.readyUnlocked : t.readyProtected,
  shared: unlocked ? t.sharedUnlocked : t.sharedProtected,
  canceled: t.canceled,
  shareError: t.shareError,
});

export default withIslandBoundary(function PdfSecurityTool({ intent = 'unlock', navigate = (href) => { window.location.href = href; }, messages, shellMessages, isOnline = () => navigator.onLine, chunkFailureTarget }: {
  intent?: string;
  /** Tests only: jsdom cannot navigate. */
  navigate?: (href: string) => void;
  messages?: Partial<SecurityMessages>;
  shellMessages?: Partial<ShellMessages>; isOnline?: () => boolean;
  /** Tests only: where the PDK-134 chunk-failure hand-off is dispatched (default window). */
  chunkFailureTarget?: EventTarget;
}) {
  const t: SecurityMessages = { ...englishSecurityMessages, ...messages };
  const WRONG_PASSWORD = t.wrongPassword;
  const OFFLINE_NOT_READY = shellMessages?.offlineNotReady ?? englishShellMessages.offlineNotReady;
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState('idle'); // idle | processing | done | error
  useHoldUpdate(status === 'processing');
  useHoldUpdate(file !== null, 'open');
  const [mode, setMode] = useState<string | null>(null); // 'unlock' | 'protect' | null
  const { url: downloadUrl, setBlob: setDownloadBlob, clear: clearDownload } = useObjectUrls();
  const [outputBlob, setOutputBlob] = useState<Blob | null>(null); // what Download, Share and the hand-off row pass on
  const outputGenerationRef = useRef(0);
  const [noPassword, setNoPassword] = useState(false); // owner-password-only: unlocked with no password asked
  // The tool that sent the file here, if one did. Redact sends a protected file over as a detour, so
  // once it is open the way on is back to Redact, not a choice of next steps (ux-design-guidelines 13).
  const [origin, setOrigin] = useState<string | null>(null);
  const [errorText, setErrorText] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [readError, setReadError] = useState<string | null>(null); // why the picked file could not be checked
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const [passwordMissing, setPasswordMissing] = useState(false); // Unlock or Protect was pressed with nothing typed
  // The person's own output name, for the file it was typed for; null or another file means the automatic one.
  const [typedName, setTypedName] = useState<{ file: File; name: string } | null>(null);
  const [renaming, setRenaming] = useState(false);

  // The output exists only after a password submit, so it is not a usePreparedOutput build: this is
  // the finished result the shared flow shares, counts, and hands off.
  const unlocked = mode === 'unlock';
  const prepared = { status: outputBlob && status === 'done' ? 'ready' as const : 'idle' as const, blob: outputBlob, url: downloadUrl, parts: null, generation: outputGenerationRef.current, prepareNow: () => {} };
  const automaticName = file && mode ? outputFileName(file.name, mode).replace(/\.pdf$/, '') : '';
  const outputTitle = typedName && typedName.file === file ? typedName.name : automaticName;
  const fileName = automaticName ? `${outputTitle}.pdf` : '';
  const renameOutput = (next: string) => setTypedName(file && next && next !== automaticName ? { file, name: next } : null);
  const downloadFlow = useDownloadFlow({
    prepared, from: mode === 'protect' ? 'protect' : 'unlock',
    fileName,
    blocked: null,
    announce: setAnnouncement,
    messages: flowMessages(t, unlocked),
    navigate,
  });
  const { reset: resetDownloadFlow } = downloadFlow;
  // DEBT-18: both async paths here belong to one file, so they share one run.
  // `begin()` supersedes whatever was in flight (a second pick retires the
  // first file's encryption check), and resetOutput - which every file pick
  // and every password edit already calls - retires a running unlock/protect.
  // No keys: nothing invalidates a run without going through one of those.
  const fileRun = useLatestRun();

  const resetOutput = () => {
    fileRun.invalidate();
    resetDownloadFlow();
    setStatus('idle');
    clearDownload();
    setOutputBlob(null);
  };

  // Shared by the password form and the no-password path. Captured before the
  // await, and used instead of the `file`/`mode` state below, so the result can
  // never be written under a newer file's name.
  const runSecurity = async (sourceFile: File, sourceMode: string, pw: string) => {
    setStatus('processing');
    setAnnouncement(sourceMode === 'unlock' ? t.unlockingAnnounce : t.protectingAnnounce);
    const run = fileRun.begin();

    try {
      const blob = sourceMode === 'unlock'
        ? await unlockPdf(sourceFile, pw)
        : await protectPdf(sourceFile, pw);

      if (!run.isCurrent()) return;
      run.settle();
      setDownloadBlob(blob);
      outputGenerationRef.current += 1;
      setOutputBlob(blob);
      setStatus('done');
      setAnnouncement(sourceMode === 'unlock' ? t.readyUnlocked : t.readyProtected);
    } catch (err) {
      console.error(err);
      // Same rule on the way out: a failure for a file nobody is looking at must not put the loaded one in error.
      const { kind, report } = judgeRunFailure(err, { sourceMode, bytes: sourceFile.size, current: run.isCurrent(), isOnline, target: chunkFailureTarget });
      if (report) reportError('pdf_tool_run', report, sourceMode);
      if (kind === null) return;
      if (kind === 'reloading') { run.settle(); backToEmpty(); return; }
      run.settle();
      setStatus('error');
      const failure = describeRunFailure(err, sourceMode, kind, { ...t, offline: OFFLINE_NOT_READY });
      setErrorText(failure.text);
      setAnnouncement(failure.announcement);
      if (err instanceof WrongPasswordError) {
        passwordRef.current?.focus();
        passwordRef.current?.select();
      }
    }
  };

  // PDK-134: a stale-build chunk failure is being handled by a page reload; show nothing, report nothing.
  const backToEmpty = () => { resetOutput(); setFile(null); carryOnReload('unlock', null); setMode(null); setAnnouncement(''); };

  const handleFilesAdded = async (files: FileList | File[], from: string | null = null) => {
    const incoming = Array.from(files).filter((f) => isPdfFile(f));
    if (incoming.length === 0) return;
    const selectedFile = incoming[0];
    setPasswordMissing(false);
    setFile(selectedFile); carryOnReload('unlock', selectedFile); // PDK-158: rides a reload as a hand-off, from the pick (the failure can land before a render)
    setPassword('');
    resetOutput();
    setMode(null);
    setReadError(null);
    setNoPassword(false);
    setOrigin(from);
    recordAction('add_files');
    setAnnouncement(formatMessage(t.checkingFile, { name: selectedFile.name }));

    const run = fileRun.begin();
    const tool = intent === 'protect' ? 'Protect' : 'Unlock';
    let protection: Awaited<ReturnType<typeof probeEncryption>>;
    let bytes: ArrayBuffer | null = null;
    try {
      bytes = await readPickedFile(selectedFile, tool);
      protection = await probeEncryption(bytes);
    } catch (err) {
      console.error(err);
      if (!run.isCurrent()) return;
      const kind = classifyOpenFailure(err, { online: isOnline(), target: chunkFailureTarget });
      if (kind === 'reloading') { run.settle(); backToEmpty(); return; }
      const offline = kind === 'offline';
      if (!offline) reportError('pdf_tool_run', await checkFailure(err, tool, bytes, selectedFile.size), 'check_encryption');
      if (!run.isCurrent()) return;
      run.settle();
      const message = offline ? OFFLINE_NOT_READY : t.openFailed;
      setReadError(message);
      setStatus('error');
      setAnnouncement(offline ? message : formatMessage(t.couldNotRead, { message }));
      return;
    }
    // A slower check on a file that has since been replaced must not decide
    // the form's mode: offering Unlock for a file with no password sends
    // handleSubmit down the unlockPdf branch, which can only ever fail.
    if (!run.isCurrent()) return;
    run.settle();
    if (protection === 'unreadable') {
      void unreadablePick(tool, bytes).then((named) => { if (named) reportError('pdf_tool_run', named, 'check_encryption'); }); // reason: unreadablePick never rejects
      const message = t.unreadable;
      setReadError(message);
      setStatus('error');
      setAnnouncement(formatMessage(t.couldNotRead, { message }));
      return;
    }
    const newMode = protection === 'open' ? 'protect' : 'unlock';
    setMode(newMode);

    if (protection === 'owner-restricted') {
      // Opens with an empty password: no field to show, the unlock just runs.
      setNoPassword(true);
      await runSecurity(selectedFile, 'unlock', '');
    } else if (newMode === 'unlock') {
      setAnnouncement(formatMessage(t.loadedUnlock, { name: selectedFile.name }));
    } else {
      setAnnouncement(formatMessage(t.loadedProtect, { name: selectedFile.name }));
    }
  };

  useHandoffIntake('unlock', (handedOff, from) => { void handleFilesAdded([handedOff], from ?? null); /* reason: handleFilesAdded catches and shows its own failure */ });

  const handlePasswordChange = (event: Event) => {
    setPassword((event.currentTarget as HTMLInputElement).value);
    setPasswordMissing(false);
    if (status !== 'idle') resetOutput();
  };

  const handleSubmit = async (event: Event) => {
    event.preventDefault();
    if (!file || !mode) return;
    // The button is never dead: with nothing typed it goes to the field and says what is missing.
    if (!password) {
      setPasswordMissing(true);
      setAnnouncement(mode === 'unlock' ? t.passwordMissingUnlock : t.passwordMissingProtect);
      passwordRef.current?.focus();
      return;
    }
    recordAction('export');
    await runSecurity(file, mode, password);
  };

  const hasFiles = !!file;
  const returnTool = returnToolOf(origin);
  const preview = planPreview({ mode: mode as 'unlock' | 'protect' | null, status, noPassword }, t);
  const previewSource = preview?.source === 'input' ? file : preview?.source === 'output' ? outputBlob : null;

  // The phone bar waits for an output: while the password form is the primary there is nothing to download.
  const finished = !!mode && status === 'done' && !!downloadUrl && !!outputBlob;
  const phoneBar = finished && (
    <SecurityPhoneBar t={t} mode={mode} flow={downloadFlow} prepared={prepared} fileName={fileName} size={outputBlob.size} returnTool={returnTool} />
  );

  return (
    <BasePdfTool
      hasFiles={hasFiles}
      onFilesAdded={(files: FileList | File[]) => handleFilesAdded(files)}
      intake={{ multiple: false }}
      identity={{ file, label: file?.name, meta: describeFile(file), hidden: true }}
      empty={{ art: <UnlockVerb />, message: intent === 'unlock' ? t.emptyUnlock : t.emptyProtect }}
      analytics={{
        tool: mode === 'protect' ? 'protect' : mode === 'unlock' ? 'unlock' : undefined,
        pageTool: intent === 'protect' ? 'protect' : 'unlock',
        // A mistyped password is the form working, not an operation that failed: it stays out of the failure count.
        status: status === 'error' && errorText === WRONG_PASSWORD ? 'needs_password' : status,
      }}
    >
      {hasFiles && (
        <div class={layoutStyles['finish-frame']}>
        {phoneBar}
        <div class={`${styles['loaded-layout']}${returnTool ? ` ${styles['return-first']}` : ''}`} data-fills-stage>
          {/* The output's name over its preview (UX guideline 20). Below 1024px this wrapper is no box,
              so the password form sits between the two. */}
          <div class={`${styles.document} ${layoutStyles.stage}`}>
            <h2 class={`${workspaceStyles['doc-heading']} ${styles.heading}`} data-output-heading>
              {mode ? (
                <OutputName name={outputTitle} label={t.fileNameLabel} onRename={renameOutput} onEditingChange={setRenaming} wrapOnPhone />
              ) : (
                <bdi class={styles['plain-name']}>{file?.name}</bdi>
              )}
            </h2>
            {preview ? <PagePreview plan={preview} source={previewSource} failed={status === 'error'} label={t.firstPageLabel} /> : (
              <PagePreview plan={placeholderPlan(t, !!readError)} source={null} pending={!readError} label={t.firstPageLabel} />
            )}
          </div>
          <div class={styles.controls}>
          {!mode && status === 'error' && readError && (
            <ErrorMessage title={readError === OFFLINE_NOT_READY ? '' : t.readErrorTitle}>{readError}</ErrorMessage>
          )}
          {mode && (noPassword ? (
            <p class={styles.line}>
              {status === 'error'
                ? (errorText === OFFLINE_NOT_READY ? null : t.noPasswordFailed)
                : status === 'done'
                  ? t.noPasswordDone
                  : status === 'processing' ? t.noPasswordProcessing : t.noPasswordTakesOff}
            </p>
          ) : !(mode === 'unlock' && status === 'done') && (
            // Once unlocked, the password has done its job and the form goes. Protect keeps its field:
            // there the password is a setting of the output, and changing it starts over.
            <form class={styles['unlock-form']} onSubmit={handleSubmit}>
              <label class={styles['unlock-label']} htmlFor="security-password">
                {mode === 'unlock' ? t.passwordLabelUnlock : t.passwordLabelProtect}
              </label>
              <input
                ref={passwordRef}
                id="security-password"
                class={styles['unlock-password-input']}
                type="password"
                value={password}
                onInput={handlePasswordChange}
                placeholder={mode === 'unlock' ? t.passwordPlaceholderUnlock : t.passwordPlaceholderProtect}
                autoComplete={mode === 'unlock' ? "off" : "new-password"}
                autoFocus
                aria-invalid={passwordMissing || undefined}
                aria-describedby={passwordMissing ? 'security-password-missing' : undefined}
              />
              {passwordMissing && (
                <p class={styles.line} id="security-password-missing" data-password-missing>
                  {mode === 'unlock' ? t.passwordMissingUnlock : t.passwordMissingProtect}
                </p>
              )}

              {/* One primary control with states: when the output exists, Download takes its place. */}
              {status !== 'done' && (
                <SubmitButton processing={status === 'processing'} label={mode === 'unlock' ? t.unlockPdf : t.protectPdf} busyLabel={mode === 'unlock' ? t.unlocking : t.protecting} />
              )}
            </form>
          ))}

          {mode && status === 'error' && <ErrorMessage title={errorText === OFFLINE_NOT_READY ? '' : undefined}>{errorText}</ErrorMessage>}
          </div>

          <SecurityActions t={t} mode={mode} finished={finished} prepared={prepared} flow={downloadFlow} detail={finished ? isolateLtr(formatFileSize(outputBlob.size), t.dir) : ''} fileName={fileName} returnTool={returnTool} renaming={renaming} />
          <div class={styles.replace}>
            <ReplaceFileLine />
          </div>
        </div>
        </div>
      )}

      <p class="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>

    </BasePdfTool>
  );
}, 'PdfSecurityTool');
