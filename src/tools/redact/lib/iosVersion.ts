/**
 * The iOS or iPadOS version, as "18.3", or undefined on anything else or when nothing says. Pure.
 *
 * Two numbers can tell it. Since iOS 26 Safari freezes the system's own at 18_6 or 18_7, while its `Version/`, which is the
 * system's too, moves on; Chrome and Firefox leave `Version/` out and give the true system. So the higher one is right.
 */
import { isIOSDevice, type NavigatorPlatformInfo } from '#lib/app/platform.ts';

export function iosVersion(nav: NavigatorPlatformInfo): string | undefined {
  if (!isIOSDevice(nav)) return undefined;
  const ua = nav.userAgent ?? '';
  const [best] = [/OS (\d{1,3})_(\d{1,2}).* like Mac/.exec(ua), /Version\/(\d{1,3})\.(\d{1,2})/.exec(ua)]
    .flatMap((hit) => (hit ? [[Number(hit[1]), Number(hit[2])] as const] : []))
    .sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  return best?.join('.');
}
