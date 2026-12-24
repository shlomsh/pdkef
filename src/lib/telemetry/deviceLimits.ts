/**
 * What a report can only know if it was asked for earlier, because the browser answers later (PDK-162): noted when a file
 * opens (environmentSteps.ts), read by pageFacts.ts, which reads everything else at the moment of the error.
 */
import type { OpenSize } from './errorReportSchema.ts';

/** The device's memory as the browser rounds it (Chromium only; usage events read it here too) and the free storage as a band. */
type DeviceLimits = { memory_gb?: number; free_storage?: OpenSize };

export const deviceLimits: DeviceLimits = {};
