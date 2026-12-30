/**
 * What the device, the browser and the page were like when something failed, read at that moment and in one place, so
 * every report carries it whatever threw and wherever (docs/error-context.md). Bands and closed names only; a fact
 * the browser does not give is left out. Never throws.
 */
import { filesInHand } from '../handoff/fileArrival.ts';
import { browserVersion } from './browserVersion.ts';
import { deviceLimits } from './deviceLimits.ts';
import { coresBand, sizeBand } from './factBands.ts';
import { timeline } from './timeline.ts';

type Extras = Navigator & {
  deviceMemory?: number;
  connection?: { effectiveType?: string; rtt?: number; saveData?: boolean };
};

/** Each reader is on its own, so a browser that refuses one keeps the others. */
const READERS: Record<string, () => unknown> = {
  browser_version: () => browserVersion(navigator.userAgent),
  // Only Apple's phones and tablets still say; other systems freeze the number they send.
  os_version: () => /OS (\d{1,3})_\d+.* like Mac/.exec(navigator.userAgent)?.[1],
  engine: () => ('GestureEvent' in window ? 'webkit' : 'mozInnerScreenX' in window ? 'gecko' : 'blink'),
  automated: () => navigator.webdriver === true || /Headless/.test(navigator.userAgent) || undefined,
  in_app: () => /; wv\)|FBAN|FBAV|Instagram|Line\/|(?:iPhone|iPad)(?!.*Safari\/)/.test(navigator.userAgent) || undefined,
  cores: () => navigator.hardwareConcurrency && coresBand(navigator.hardwareConcurrency),
  memory_gb: () => (navigator as Extras).deviceMemory,
  heap: () => {
    const used = (performance as { memory?: { usedJSHeapSize?: number } }).memory?.usedJSHeapSize;
    return used && sizeBand(used);
  },
  online: () => navigator.onLine,
  net_type: () => (navigator as Extras).connection?.effectiveType,
  net_rtt_ms: () => (navigator as Extras).connection?.rtt,
  save_data: () => (navigator as Extras).connection?.saveData || undefined,
  visible: () => document.visibilityState === 'visible',
  // The browser threw the tab away for memory and loaded it again.
  was_discarded: () => (document as { wasDiscarded?: boolean }).wasDiscarded || undefined,
  open_s: () => Math.round(performance.now() / 1000),
};

export function pageFacts(): Record<string, unknown> {
  const facts: Record<string, unknown> = { ...deviceLimits };
  for (const [name, read] of Object.entries(READERS)) {
    try {
      const value = read();
      if (value !== undefined && value !== 0 && value !== '') facts[name] = value;
    } catch {
      // expected: a browser that refuses one fact keeps the others
    }
  }
  return { ...facts, ...filesInHand(), timeline: timeline() };
}
