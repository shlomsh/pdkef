import { useEffect, useState } from 'preact/hooks';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { workFailed } from '#lib/telemetry/failed.ts';
import { driveOpenHref, DRIVE_HOME_HANDOFF } from './drive/driveIntent.ts';
import { isIOSDevice } from '#lib/app/platform.ts';
import styles from './FileDropzone.module.css';

/* DRIVE-02: the Drive link starts as the server render has it (returning to "/", online) so nothing
   shifts; only the mount effects read location or navigator. A file picked in the Drive app comes
   back as a hand-off and is treated as a drop. Mounted for the first-screen launcher only.

   On iPhone and iPad the link's place says how to reach Drive from the file picker instead: that way
   needs no second page and no sign-in. The hand-off is still taken, so a file on its way back lands. */
export default function DriveLink({ label, pickerHint, onFiles }: { label: string; pickerHint: string; onFiles: (files: File[]) => Promise<void> }) {
  const [returnTo, setReturnTo] = useState('/');
  const [online, setOnline] = useState(true);
  const [ios, setIos] = useState(false);
  useEffect(() => {
    setIos(isIOSDevice(navigator));
    setReturnTo(window.location.pathname);
    const sync = () => setOnline(navigator.onLine !== false);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => { window.removeEventListener('online', sync); window.removeEventListener('offline', sync); };
  }, []);
  useEffect(() => {
    let cancelled = false;
    void import('#lib/drafts/draftStore.ts').then(async ({ takeHandoff }) => { // reason: the catch below covers a failed read
      const record = await takeHandoff(DRIVE_HOME_HANDOFF);
      if (cancelled || !record) return;
      const files = (record.files ?? [record]).filter(item => item?.fileBytes).map(item =>
        new File([item.fileBytes as ArrayBuffer], item.fileName ?? 'document.pdf', { type: item.fileType }));
      if (files.length) void onFiles(files); // reason: readCopies settles every read and handOff catches its own failure
    }).catch((err) => {
      // A blocked store reads as null; this is the store's code or the read itself failing, and the picked file is lost.
      reportError('handoff', workFailed('DriveTakeArrival', err, { op: 'read', bytes: 'unknown' }), 'take_drive_arrival');
    });
    return () => { cancelled = true; };
  }, []);
  if (ios) return <div class={styles.drive} data-drive-hint hidden={!online}>
    <img src="/images/brand/google-drive-2026.png" alt="" width="20" height="20" />{pickerHint}
  </div>;
  return <a class={styles.drive} href={driveOpenHref({ returnTo })} hidden={!online}>
    <img src="/images/brand/google-drive-2026.png" alt="" width="20" height="20" />{label}
  </a>;
}
