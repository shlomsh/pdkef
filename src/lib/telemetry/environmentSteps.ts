/**
 * The environment as step-diary steps (PDK-146) and as device limits for an error report (PDK-162): low memory, little storage, a slow connection, an update
 * waiting. Called from tool code only (a file open), never from the site-wide scripts, so no page that
 * never opens a file pays for it. Once per page; never throws, never rejects.
 */
import { deviceLimits } from './deviceLimits.ts';
import { sizeBand } from './factBands.ts';
import { recordStep } from './stepDiary.ts';

const LOW_DISK_BYTES = 100 * 1024 * 1024;
let done = false;

type NavigatorExtras = Navigator & {
  deviceMemory?: number;
  connection?: { saveData?: boolean; effectiveType?: string };
};

/** The browser's main version, off the first token that names one. Pure. @testSeam */
export function browserVersion(ua: string): number | undefined {
  const hit = /(?:SamsungBrowser|Chrome|CriOS|Firefox|FxiOS|Version)\/(\d{1,4})/.exec(ua);
  return hit ? Number(hit[1]) : undefined;
}

export function recordEnvironment(): void {
  if (done || typeof navigator === 'undefined') return;
  done = true;
  const nav = navigator as NavigatorExtras;
  try {
    const version = browserVersion(nav.userAgent);
    if (version) deviceLimits.browser_version = version;
    if (typeof nav.deviceMemory === 'number') {
      deviceLimits.memory_gb = nav.deviceMemory;
      if (nav.deviceMemory <= 2) recordStep('mem_low');
    }
  } catch {
    // expected: evidence only, an odd navigator must never stop an open
  }
  try {
    const c = nav.connection;
    if (c && (c.saveData === true || c.effectiveType === 'slow-2g' || c.effectiveType === '2g')) recordStep('net_slow');
  } catch {
    // expected: evidence only, an odd navigator must never stop an open
  }
  void lowDisk(nav); // reason: evidence only, it catches its own errors and never rejects
  void updateWaiting(nav); // reason: evidence only, it catches its own errors and never rejects
}

async function lowDisk(nav: NavigatorExtras): Promise<void> {
  try {
    const estimate = await nav.storage?.estimate();
    if (estimate && typeof estimate.quota === 'number' && typeof estimate.usage === 'number') {
      const free = estimate.quota - estimate.usage;
      deviceLimits.free_storage = sizeBand(free);
      if (free < LOW_DISK_BYTES) recordStep('disk_low');
    }
  } catch {
    // expected: evidence only, a refused estimate records nothing
  }
}

async function updateWaiting(nav: NavigatorExtras): Promise<void> {
  try {
    if ((await nav.serviceWorker?.getRegistration())?.waiting) recordStep('sw_waiting');
  } catch {
    // expected: evidence only, a refused lookup records nothing
  }
}

/** @testSeam */
export function resetEnvironmentForTest(): void {
  done = false;
  for (const key of Object.keys(deviceLimits)) Reflect.deleteProperty(deviceLimits, key);
}
