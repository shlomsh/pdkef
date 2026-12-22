import { MAX_AGE_MS } from '#lib/drafts/draftPolicy.js';
import { RECENT_FILES_META_KEY } from '#lib/drafts/recentFilesKey.js';

/** On <html> when this browser holds files for the home page: how many rows of three they take, '1' or '2'. */
export const SAVED_FILES_HINT = 'data-saved-files';

/**
 * Runs in the home page's <head>, before anything is painted. The page is served with the practice letter
 * in it, and only the browser knows whether there are files to show instead: found out later, the letter
 * showed and was then swapped for them. RecentFiles.module.css holds their space from this; useHomeRecents
 * takes the hint back when there turn out to be none.
 */
export const savedFilesHintScript = `(function () {
  try {
    var oldest = Date.now() - ${MAX_AGE_MS};
    var files = JSON.parse(localStorage.getItem('${RECENT_FILES_META_KEY}') || '[]').filter(function (file) { return file && file.savedAt > oldest; });
    if (files.length) document.documentElement.setAttribute('${SAVED_FILES_HINT}', files.length > 3 ? '2' : '1');
  } catch (e) {}
})();`;
