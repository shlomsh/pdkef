import { allowWrites, refuseWrites } from '#lib/drafts/draftRemovalWatch.ts';
import { loadRecentFile, readRecentFiles, removeRecentEntry, sourceIdForBytes } from '#lib/drafts/draftStore.ts';

/** Where the open file is kept in this browser. */
export interface KeptCopies {
  /** Every entry to remove, the open file's own last: while that one stays, the file is still open and kept as before. */
  ids: string[];
  /** One of them is a list of files, such as a Merge, that holds other files too. */
  inList: boolean;
}

/**
 * Finds the open file wherever it is kept. Sign and Highlight take a PDF's comments out before they keep it, so theirs is
 * another entry (`readBack.ts`): the same file always gives the same one, so taking the comments out again tells. That reads the
 * whole PDF, so only files of the same name are compared that way. Rejects when a copy cannot be read or compared.
 */
export async function findKeptCopies(bytes: unknown, name: string): Promise<KeptCopies> {
  // expected: bytes that cannot be hashed were never stored either (reported in draftSourceId.ts)
  const own = await sourceIdForBytes(bytes).catch(() => null);
  if (!own) return { ids: [], inList: false };
  const withoutComments = async (of: ArrayBuffer) => {
    const { importStandardAnnotations } = await import('#editor/comments/importAnnotations.ts');
    return sourceIdForBytes((await importStandardAnnotations(of, 'Redact')).bytes);
  };
  let ownBare: Promise<string | null> | undefined;
  const isSame = async (other: ArrayBuffer, otherName: string) => {
    if (await sourceIdForBytes(other) === own) return true;
    if (otherName !== name) return false;
    ownBare ??= withoutComments(bytes as ArrayBuffer);
    return await withoutComments(other) === await ownBare;
  };

  const ids: string[] = [];
  let inList = false;
  for (const row of readRecentFiles()) {
    // Only a list of files says how many it has.
    if (row.id === own || (row.fileCount === undefined && (row.fileName !== name || row.fileType !== 'application/pdf'))) continue;
    const kept = await loadRecentFile(row.id);
    for (const file of kept?.files ?? (kept?.fileBytes ? [{ fileBytes: kept.fileBytes, fileName: kept.fileName }] : [])) {
      if (!file.fileBytes || !await isSame(file.fileBytes, file.fileName ?? '')) continue;
      ids.push(row.id);
      inList ||= (kept?.files?.length ?? 1) > 1;
      break;
    }
  }
  return { ids: [...ids, own], inList };
}

/**
 * Removes them all. The caller reloads once it is true: only that also empties the page's memory. False when the store could
 * not remove one; the file then stays open and goes on being saved.
 */
export async function removeKeptCopies({ ids }: KeptCopies): Promise<boolean> {
  ids.forEach(refuseWrites);
  for (const id of ids) {
    if (await removeRecentEntry(id)) continue;
    ids.forEach(allowWrites);
    return false;
  }
  return true;
}
