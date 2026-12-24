// What a failed getUserMedia means for the viewfinder (SCAN-08). Pure.
import type { CameraStatus } from './types.ts';

/** Refused: the person or the page's policy said no. Anything else (no camera, in use, a missing
 * mediaDevices) is unavailable. Both hand over to the native photo input. */
export function cameraStatusFor(error: unknown): Extract<CameraStatus, 'refused' | 'unavailable'> {
  const name = (error as { name?: unknown } | null)?.name;
  return name === 'NotAllowedError' || name === 'SecurityError' ? 'refused' : 'unavailable';
}

/** The device has no camera, or the browser offers none to a page (an in-app browser): how the device is, not a failure. */
export const hasNoCamera = (error: unknown): boolean => {
  const name = (error as { name?: unknown } | null)?.name;
  return name === 'NotFoundError' || name === 'CameraUnavailable';
};
