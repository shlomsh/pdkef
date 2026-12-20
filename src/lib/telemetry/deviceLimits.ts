/**
 * What the device and browser had (PDK-162), noted when a file opens (environmentSteps.ts) and read by an error
 * report. Only the holder lives here, because every page loads it.
 */
import type { OpenSize } from './errorReportSchema.ts';

/** The browser's main version, its memory as the browser rounds it (Chromium only), and the free storage as a band. */
export type DeviceLimits = { browser_version?: number; memory_gb?: number; free_storage?: OpenSize };

export const deviceLimits: DeviceLimits = {};
