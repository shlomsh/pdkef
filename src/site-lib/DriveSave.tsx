import { useEffect, useRef, useState } from 'preact/hooks';
import { DRIVE_SAVE_CHANNEL, driveSaveKey, type DriveSaveCancel, type DriveSavePayload } from '#lib/handoff/driveSaveLink.ts';
import { parkHandoff } from '#lib/handoff/sendHandoff.ts';
import { downloadableBlob } from '#lib/output/downloadableBlob.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { WorkError } from '#lib/telemetry/diagnosedError.ts';
import { workFailed } from '#lib/telemetry/failed.ts';
import { saveToDrive, type DriveUploadError } from './drive/driveUpload.ts';
import { forgetSaved, savedToken, toGoogle } from './drive/driveSignIn.ts';
import styles from './DriveOpen.module.css';

/* MERGE-26: where a tool's Save to Google Drive lands. The tool parks its output and opens this page in a
   new tab; this page signs in (one redirect, no Picker frame), uploads, answers the tool on a
   BroadcastChannel and closes itself. The file is never lost: a failure offers it as a download. */
const TAKE_EVERY_MS = 250;
// The tool builds its file after this tab opens, so the wait covers a slow build: 2 minutes.
const TAKE_TRIES = 480;
const CLOSE_AFTER_MS = 900;

/** The tool's tab never parked the file, or it aged out before sign-in finished. */
class DriveSaveFileNeverArrived extends WorkError {
  constructor() {
    super('DriveSaveFileNeverArrived', 'the file to save to Drive never arrived', { op: 'read', bytes: 'unknown', waited_ms: TAKE_TRIES * TAKE_EVERY_MS });
  }
}

type Phase =
  | { name: 'waiting' }
  | { name: 'sign-in-failed' }
  | { name: 'saving' }
  | { name: 'saved'; link: string | null }
  | { name: 'expired' }
  | { name: 'cancelled' }
  | { name: 'failed'; error: DriveUploadError };

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function answer(id: string, status: 'saved' | 'failed', link: string | null = null) {
  try {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(DRIVE_SAVE_CHANNEL);
    channel.postMessage(status === 'saved' ? { id, status, link } : { id, status });
    channel.close();
  } catch {
    // expected: no channel in this browser; the tool simply is not told
  }
}

function retriedFlag(id: string) {
  const key = `drive-save-retried-${id}`;
  return {
    get: () => {
      try {
        return sessionStorage.getItem(key) === '1';
      } catch {
        // expected: storage blocked; the one retry is then not remembered
        return false;
      }
    },
    set: () => {
      try {
        sessionStorage.setItem(key, '1');
      } catch {
        // expected: storage blocked; the one retry is then not remembered
      }
    },
  };
}

async function takeRecord(id: string, cancelled: () => boolean): Promise<DriveSavePayload | null> {
  const { takeHandoff } = await import('#lib/drafts/draftStore.ts');
  for (let i = 0; i < TAKE_TRIES && !cancelled(); i++) {
    const record = await takeHandoff(driveSaveKey(id));
    if (record && Array.isArray(record.files) && record.files.length > 0) return record as unknown as DriveSavePayload;
    await pause(TAKE_EVERY_MS);
  }
  return null;
}

export default function DriveSave({ id, failed }: { id: string; failed: boolean }) {
  const [phase, setPhase] = useState<Phase>(failed ? { name: 'sign-in-failed' } : { name: 'waiting' });
  const cancelledRef = useRef(false);
  const payload = useRef<DriveSavePayload | null>(null);
  const token = useRef<string | null>(null);
  const [downloads, setDownloads] = useState<{ name: string; href: string }[]>([]);

  const upload = async () => {
    const data = payload.current;
    if (!data || !token.current) return;
    setPhase({ name: 'saving' });
    const result = await saveToDrive(fetch, token.current, data);
    if (result.ok) {
      answer(id, 'saved', result.link);
      setPhase({ name: 'saved', link: result.link });
      setTimeout(() => window.close(), CLOSE_AFTER_MS);
      return;
    }
    const retried = retriedFlag(id);
    if (result.error === 'unauthorized' && !retried.get()) {
      // The saved token was stale: park the file again (a redirect loses memory) and sign in once more.
      retried.set();
      forgetSaved();
      try {
        await parkHandoff(driveSaveKey(id), data);
        return toGoogle('none', location.search);
      } catch (err) {
        // The device would not keep the file; the failure below offers it as a download.
        const bytes = data.files.reduce((sum, file) => sum + file.fileBytes.byteLength, 0);
        reportError('handoff', workFailed('DriveSaveReparkFile', err, { op: 'write', bytes }), 'repark_drive_save');
      }
    }
    answer(id, 'failed');
    setDownloads(data.files.map((f) => ({ name: f.fileName, href: URL.createObjectURL(downloadableBlob(new Blob([f.fileBytes], { type: f.fileType }))) })));
    setPhase({ name: 'failed', error: result.error });
  };

  // The tool could not build the file: stop waiting, close, and say so if the browser keeps the tab open.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(DRIVE_SAVE_CHANNEL);
    channel.onmessage = (event: MessageEvent<DriveSaveCancel>) => {
      if (event.data?.id !== id || event.data.status !== 'cancelled') return;
      cancelledRef.current = true;
      setPhase({ name: 'cancelled' });
      window.close();
    };
    return () => channel.close();
  }, [id]);

  useEffect(() => {
    if (failed) return;
    const saved = savedToken();
    if (!saved) return toGoogle('none', location.search);
    token.current = saved;
    void (async () => { // reason: a failure below ends on the 'expired' line, never on a page stuck saving
      let takeFailed = false;
      try {
        payload.current = await takeRecord(id, () => cancelledRef.current);
      } catch (err) {
        // The store's code did not load; the person sees the same line as for a record that aged out.
        reportError('handoff', workFailed('DriveSaveTakeFile', err, { op: 'read', bytes: 'unknown' }), 'take_drive_save');
        takeFailed = true;
        payload.current = null;
      }
      if (cancelledRef.current) return;
      if (!payload.current) {
        // Parked hand-offs age out (HANDOFF_MAX_AGE_MS), so a slow sign-in can arrive to nothing. The file is safe in the tool's tab.
        if (!takeFailed) reportError('handoff', new DriveSaveFileNeverArrived(), 'take_drive_save');
        answer(id, 'failed');
        return setPhase({ name: 'expired' });
      }
      await upload();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, on arrival
  }, []);

  if (phase.name === 'sign-in-failed') {
    return (
      <div class={styles.panel}>
        <p class={styles.error} role="alert">Google sign-in did not finish. You can try again.</p>
        <button type="button" class={styles.primary} onClick={() => toGoogle('select_account', location.search)}>Try again</button>
      </div>
    );
  }
  if (phase.name === 'expired') {
    return (
      <div class={styles.panel}>
        <p class={styles.error} role="alert">That took a little too long. Your file is still in the tab you came from, so you can save it from there.</p>
      </div>
    );
  }
  if (phase.name === 'cancelled') {
    return (
      <div class={styles.panel}>
        <p class={styles.lead} role="status">Nothing was saved. Your work is still in the tab you came from.</p>
      </div>
    );
  }
  if (phase.name === 'failed') {
    return (
      <div class={styles.panel}>
        <p class={styles.error} role="alert">
          {phase.error === 'quota' ? 'Your Google Drive is full.' : 'That did not reach Google Drive.'} You can download the file instead.
        </p>
        {downloads.map((d) => (
          <a key={d.href} class={styles.back} href={d.href} download={d.name}>Download {d.name}</a>
        ))}
        {phase.error !== 'quota' && payload.current && (
          <button type="button" class={styles.primary} onClick={() => void upload()}>Try again</button>
        )}
      </div>
    );
  }
  if (phase.name === 'saved') {
    return (
      <div class={styles.panel}>
        <p class={styles.lead} role="status">Saved to My Drive</p>
        {phase.link && <a class={styles.back} href={phase.link} target="_blank" rel="noopener">Open in Google Drive</a>}
      </div>
    );
  }
  return (
    <div class={styles.panel}>
      <p class={styles.lead} role="status">Saving to Google Drive...</p>
    </div>
  );
}
