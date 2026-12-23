import { MAX_AGE_MS } from '#lib/drafts/draftPolicy.js';
import { RECENT_FILES_META_KEY } from '#lib/drafts/recentFilesKey.js';

/** On <html> when this browser holds files for the home page: how many rows of three they take, '1' or '2'. */
export const SAVED_FILES_HINT = 'data-saved-files';
const FILES_PER_ROW = 3;
/** The hint's value for this many files, at least one. */
export const savedFilesRows = (count: number) => (count > FILES_PER_ROW ? '2' : '1');

/**
 * Runs in the home page's <head>, before anything is painted. The page is served with the practice letter
 * in it, and only the browser knows whether there are files to show instead: found out later, the letter
 * showed and was then swapped for them. It also picks the launcher's layout (FileDropzone.module.css, PDK-219)
 * and holds the files' space (RecentFiles.module.css); useHomeRecents keeps it in step from then on.
 */
export const savedFilesHintScript = `(function () {
  try {
    var oldest = Date.now() - ${MAX_AGE_MS};
    var files = JSON.parse(localStorage.getItem('${RECENT_FILES_META_KEY}') || '[]').filter(function (file) { return file && file.savedAt > oldest; });
    if (files.length) document.documentElement.setAttribute('${SAVED_FILES_HINT}', files.length > ${FILES_PER_ROW} ? '2' : '1');
  } catch (e) {}
})();`;
