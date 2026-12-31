// @ts-check
// Workspace retention policy for every persisted editor draft. Keep the timestamp
// calculation and expiry check together so a policy change applies to drafts
// created by older versions too: only `savedAt` is persisted, never a frozen
// `expiresAt` value.

export const MAX_AGE_MS = 28 * 24 * 60 * 60 * 1000; // 28 days

/**
 * Bump when a future change needs a real migration step; the editor's
 * `registry/draftValidation.ts` (`migrateDraftRecord`) is the place to add it.
 * Stamped onto every record written by `useDraftPersistence.js`'s
 * `buildRecord`; a record with no `schemaVersion` predates this and is treated
 * as version 0. Lives here, not in the editor, so the draft layer under
 * `src/lib/` imports nothing from `src/editor/` (DEBT-04).
 * 4: `extra.readBack` work sits over a source PDF that still has its annotations. An older build would
 * draw them twice and save without the flag, so it must leave the work alone (PDK-195).
 */
export const DRAFT_SCHEMA_VERSION = 4;

/**
 * Work saved by a newer release (a rollback, or an old tab still open): older code leaves it as it is (PDK-195).
 * @param {object | null | undefined} work
 * @param {number} currentVersion
 */
export function isFromNewerVersion(work, currentVersion) {
  const version = /** @type {{ schemaVersion?: unknown } | null | undefined} */ (work)?.schemaVersion;
  return typeof version === 'number' && Number.isFinite(version) && version > currentVersion;
}

/**
 * Stamp a newly persisted draft. This is intentionally the sole write-side
 * timestamp helper, shared by the draft store and its display metadata.
 */
export function createDraftRetention(now = Date.now()) {
  return { savedAt: now };
}

/**
 * Derive the current policy's expiry for a saved timestamp. This is not stored
 * so increasing or decreasing MAX_AGE_MS in a future release takes effect on
 * existing drafts immediately.
 */
/** @param {unknown} savedAt */
export function getDraftExpiry(savedAt) {
  return Number.isFinite(savedAt) ? /** @type {number} */ (savedAt) + MAX_AGE_MS : NaN;
}

/**
 * @param {unknown} savedAt
 * @param {number} [now]
 */
export function isDraftExpired(savedAt, now = Date.now()) {
  const expiresAt = getDraftExpiry(savedAt);
  return !Number.isFinite(expiresAt) || now >= expiresAt;
}
