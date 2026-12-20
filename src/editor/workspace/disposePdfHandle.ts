/** Releases a pdf.js loading task or document, whatever state it is in. Never throws, never rejects. */
export function disposePdfHandle(handle: unknown) {
  if (!handle || typeof handle !== 'object') return;
  const destroy = Reflect.get(handle, 'destroy');
  if (typeof destroy !== 'function') return;
  // pdf.js rejects the loading/render promise when cancelled. That rejection is
  // expected here, and must not become an unhandled rejection while a newer
  // document is loading.
  // oxlint-disable-next-line landmines/no-silent-catch -- a rejection from destroying a handle that was cancelled is expected
  void Promise.resolve(destroy.call(handle)).catch(() => {});
}
