/**
 * Which page a hand-off goes to, and whether it can get there. Apart from sendHandoff.ts because the
 * shared `ui` file has no room for it: the build puts it in `site` (SITE_FOLDED, astro.config.mjs).
 */
import { deadEndPage } from '../app/toolPath.ts';
import { markReported } from '../telemetry/errorReport.ts';
import { beaconMaintenanceTransport, reportMaintenanceEvent } from '../telemetry/maintenanceTelemetry.ts';
import { canOpenPage } from './pageAvailability.ts';
import { hrefInPageLanguage } from './pageLanguage.ts';

/** Whether this device is offline, and whether it holds a page. */
export type Device = {
  offline: () => boolean;
  has: (path: string) => Promise<boolean>;
  /** Whether the target page will load; with `save`, downloading it first (pageAvailability.ts). */
  canOpen?: (path: string, save: boolean) => Promise<boolean>;
};

/** The target page is not on this device and the server does not answer. Nothing is parked and nobody moved. */
export class HandoffPageUnavailable extends Error {
  constructor(target: string) {
    super(`${target} is not available offline`);
    this.name = 'HandoffPageUnavailable';
  }
}

const thisDevice: Device = {
  offline: () => globalThis.navigator?.onLine === false,
  has: async (path) => !!(await globalThis.caches?.match(path)),
  canOpen: (path, save) => canOpenPage(path, { save }),
};

/**
 * PDK-239: the target's page in the language of the page a person is on (pageLanguage.ts). An offline hand-off to a
 * language page this device has not cached goes to the English one: those are not precached, and the worker would
 * answer with the home page.
 */
async function inPageLanguage(href: string, device: Device): Promise<string> {
  const localized = hrefInPageLanguage(href);
  if (localized === href) return href;
  if (device.offline() && !(await device.has(localized.split('?')[0]))) return href;
  return localized;
}

/** The address to go to for `target`; throws when nothing there would load. */
export async function hrefToOpen(target: string, wanted: string, save: boolean, device: Device = thisDevice): Promise<string> {
  const href = await inPageLanguage(wanted, device);
  const canOpen = device.canOpen ?? thisDevice.canOpen!;
  // The caller's bytes are already made. A plain check holds the page still, so nothing is changed that they would
  // miss; with `save` the wait can be long, and the one caller that asks has a way to back out instead.
  const body = globalThis.document?.body;
  if (body && !save) body.inert = true;
  try {
    if (await canOpen(href.split('?')[0], save)) return href;
  } finally {
    if (body && !save) body.inert = false;
  }
  const unavailable = new HandoffPageUnavailable(target);
  markReported(unavailable); // the device's connection, not a fault of ours
  // PDK-287: counted all the same; offline it waits on the device. Never throws, never waits.
  reportMaintenanceEvent({ name: 'offline_dead_end', properties: { page: deadEndPage(href.split('?')[0]), answer: 'held_back' } }, beaconMaintenanceTransport);
  throw unavailable;
}
