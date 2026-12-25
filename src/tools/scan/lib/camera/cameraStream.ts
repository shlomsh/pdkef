// The camera stream and the photo (SCAN-08). DOM.
import { CodeError } from '#lib/telemetry/diagnosedError.ts';
import { withDeadline } from '#lib/telemetry/watchdog.ts';
import { CAMERA_SIZES, INITIAL_PACE, restartWindow, stepPace, stopJudging } from './cameraPace.ts';

interface ImageCaptureLike { takePhoto(): Promise<Blob> }
declare const ImageCapture: { new (track: MediaStreamTrack): ImageCaptureLike };

/** The browser has no camera API here (an insecure page, or a browser without one). */
class CameraUnavailable extends CodeError {
  constructor({ secureContext, hasMediaDevices }: { secureContext: boolean; hasMediaDevices: boolean }) {
    super('CameraUnavailable', 'navigator.mediaDevices is not available', { asset: 'camera', secure_context: secureContext, has_media_devices: hasMediaDevices });
  }
}

export function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new CameraUnavailable({
      secureContext: typeof isSecureContext === 'boolean' ? isSecureContext : false,
      hasMediaDevices: Boolean(navigator.mediaDevices),
    });
  }
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, ...CAMERA_SIZES[0] },
  });
}

/** Plays the stream in the video element, once. */
export function attachStream(el: HTMLVideoElement | null, stream: MediaStream | null): void {
  if (!el || !stream || el.srcObject === stream) return;
  el.srcObject = stream;
  el.muted = true;
  el.playsInline = true;
  // oxlint-disable-next-line landmines/no-silent-catch -- a muted inline video that will not autoplay still delivers frames to the grab
  el.play().catch(() => {});
}

/** A photo that takes longer than this is given up, so the shutter comes back. @testSeam */
export const PHOTO_LIMIT_MS = 10_000;

/** The browser never answered a request for a photo. */
export class ScanCameraPhotoTimedOut extends CodeError {
  declare readonly limitMs: number;

  constructor({ limitMs }: { limitMs: number }) {
    super('ScanCameraPhotoTimedOut', 'the camera did not give a photo in time', { asset: 'camera' }, { limitMs });
  }
}

/** The photo. On an iPhone it comes at the track's size (SCAN-16), so the track runs at CAMERA_SIZES. */
export function takePhoto(track: MediaStreamTrack): Promise<Blob> {
  return withDeadline(new ImageCapture(track).takePhoto(), new ScanCameraPhotoTimedOut({ limitMs: PHOTO_LIMIT_MS }), 'pdf_tool_run', 'deadline_scan_camera_photo', {
    facts: () => ({ track_state: track.readyState }),
  });
}

/** Watches the checks a running camera finishes and acts on stepPace's verdict; `track` is whatever runs now. */
export function cameraPacer(track: () => MediaStreamTrack | undefined, onTooSlow: () => void) {
  let state = INITIAL_PACE;
  return {
    reset() { state = INITIAL_PACE; },
    stop() { state = stopJudging(state); },
    check(t: number, paused = false) {
      if (paused) { state = restartWindow(state); return; }
      const step = stepPace(state, t);
      state = step.state;
      if (step.verdict === 'tooSlow') onTooSlow();
      if (step.verdict !== 'stepDown') return;
      const running = track();
      // oxlint-disable-next-line landmines/no-silent-catch -- a track that refuses the smaller size keeps its own, and the next window judges that
      running?.applyConstraints({ ...running.getConstraints(), ...CAMERA_SIZES[state.size] }).catch(() => {});
    },
  };
}

export function stopCamera(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

/** The longest a photo under way keeps a closed camera running. */
const LAST_PHOTO_MS = 3000;

/** Stops the camera once the photo under way has landed: stopping it sooner throws that photo away (SCAN-78). */
export function stopCameraAfter(stream: MediaStream, photo: Promise<void> | null): void {
  if (!photo) { stopCamera(stream); return; }
  const stop = () => { clearTimeout(limit); stopCamera(stream); };
  const limit = setTimeout(stop, LAST_PHOTO_MS);
  void photo.finally(stop); // reason: the shot reports its own failure
}
