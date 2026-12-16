// PDK-152: the share-only worker's source, cut from the share block of public/sw.js so the two cannot
// drift. An installed app registers it for /share-target/ alone (src/lib/appUpdate/engagement.ts): the
// narrower scope wins the share sheet's POST, so the file stays on the device while the main worker is
// missing, still installing or unregistered. It caches nothing, never removes itself and controls no
// page, which is why it may skip waiting on install.
const START = '// --- Web Share Target';
const END = '// --- End of Web Share Target';

export function shareWorkerSource(workerSource) {
  const start = workerSource.indexOf(START);
  const end = workerSource.indexOf(END);
  if (start < 0 || end < start) throw new Error('public/sw.js has no Web Share Target block.');
  return `${workerSource.slice(start, end)}
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('fetch', (event) => {
  if (isSharePost(event.request)) event.respondWith(handleShareTarget(event.request));
});
`;
}
