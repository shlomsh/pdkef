import { registerBeforeUpdateReload } from '../appUpdate/updateHolds.ts';
import { saveHandoff } from '../drafts/draftStore.ts';

/**
 * PDK-158: the file a tool has open that is not on the device yet survives a reload.
 *
 * A reload onto the current build (a chunk that failed to load, `src/site-lib/chunkReload.ts`, or an
 * update, MEM-10) awaits `flushBeforeUpdateReload` first. While a tool carries a file, that flush writes
 * it as the tool's hand-off, marked `unopened`, and the reloaded page opens it the way it opens any
 * hand-off. Nothing is written unless the page reloads: an ordinary open costs nothing, and a file pdf.js
 * rejects is never stored. `unopened` keeps it off recents until the tool opens it (`settleHandoff`).
 *
 * A tool carries a file from the pick until the file is stored on the device (Sign, Redact and Highlight
 * cache it once pdf.js accepts it) or until the tool lets go of it (another file, reset, unmount). One
 * file, or one list, per tool: a newer call replaces the older, whose release then does nothing.
 */
type Carried = File | readonly File[];

const carried = new Map<string, { files: Carried; unregister: () => void }>();

const entry = async (file: File) => ({ fileName: file.name, fileType: file.type || undefined, fileBytes: await file.arrayBuffer() });

async function write(tool: string, files: Carried): Promise<void> {
  if (Array.isArray(files)) {
    if (files.length === 0) return;
    await saveHandoff(tool, { files: await Promise.all(files.map(entry)), unopened: true });
    return;
  }
  await saveHandoff(tool, { ...(await entry(files as File)), unopened: true });
}

export function carryOnReload(tool: string, files: Carried): () => void {
  carried.get(tool)?.unregister();
  const unregister = registerBeforeUpdateReload(() => write(tool, files));
  const mine = { files, unregister };
  carried.set(tool, mine);
  return () => {
    if (carried.get(tool) !== mine) return;
    carried.delete(tool);
    unregister();
  };
}
