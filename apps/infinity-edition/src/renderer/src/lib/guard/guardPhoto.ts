// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/guard/guardPhoto.ts — one still photo for an incident (doc 152 §5.2).
 *
 * Only through the camera gate of doc 106: main allows the camera when the
 * person turned it on in Settings › Gestures, and refuses it otherwise. Sentinel
 * has no camera switch of its own.
 *
 * When the gesture engine already holds the webcam, the photo is taken on THAT
 * stream (a second getUserMedia on the same device can fail "busy" on Windows),
 * and that stream is left running. Otherwise Sentinel opens the camera, lets
 * the auto-exposure settle a few frames (the first one is often black), takes
 * the frame, and closes the camera. Every path ends within {@link PHOTO_MS}.
 *
 * @module lib/guard/guardPhoto
 */
import { getGestureDebugStream } from '../../components/canvas/gesture/gestureDebugStatus';
import { sentinelStream } from './guardVideo';

/** Rule 9: a photo never takes longer than this. */
export const PHOTO_MS = 8_000;
/** Time given to the auto-exposure of a camera Sentinel opened itself. */
const SETTLE_MS = 600;
const JPEG_QUALITY = 0.85;

export type PhotoResult = { ok: true; jpeg: Uint8Array } | { ok: false; error: string };

export interface PhotoDeps {
  sharedStream(): MediaStream | null;
  openCamera(): Promise<MediaStream>;
  wait(ms: number): Promise<void>;
}

/** The stream a photo is taken on when one is open: the gesture engine's webcam, else Sentinel's own eyes (§21.5). */
export function sharedPhotoStream(): MediaStream | null {
  const g = getGestureDebugStream();
  return g && g.getVideoTracks().some(t => t.readyState === 'live') ? g : sentinelStream();
}

const defaultDeps: PhotoDeps = {
  sharedStream: sharedPhotoStream,
  openCamera: () => navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } }),
  wait: ms => new Promise(r => setTimeout(r, ms)),
};

function liveVideo(s: MediaStream | null): boolean {
  return !!s && s.getVideoTracks().some(t => t.readyState === 'live');
}

async function frameOf(stream: MediaStream, settleMs: number, wait: PhotoDeps['wait']): Promise<Uint8Array> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  try {
    await video.play();
    await wait(settleMs);
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) throw new Error('NO_FRAME');
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('NO_CANVAS');
    ctx.drawImage(video, 0, 0, w, h);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    if (!blob) throw new Error('NO_JPEG');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    video.pause();
    video.srcObject = null;
  }
}

/** Takes one photo. Never throws; a failure names its cause. */
export async function takeGuardPhoto(deps: PhotoDeps = defaultDeps): Promise<PhotoResult> {
  let own: MediaStream | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let opening: Promise<MediaStream> | null = null;
  try {
    const work = (async (): Promise<Uint8Array> => {
      const shared = deps.sharedStream();
      if (liveVideo(shared) && shared) return frameOf(shared, 0, deps.wait);
      opening = deps.openCamera();
      own = await opening;
      return frameOf(own, SETTLE_MS, deps.wait);
    })();
    // A frame that finishes after the timeout belongs to nobody: its failure
    // (the camera stopped under it) is expected and must not surface unhandled.
    work.catch(() => undefined);
    const jpeg = await Promise.race([
      work,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('TIMEOUT')), PHOTO_MS); }),
    ]);
    return { ok: true, jpeg };
  } catch (err) {
    const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
    const error = name === 'NotAllowedError' ? 'CAMERA_REFUSED'
      : name === 'NotReadableError' ? 'CAMERA_BUSY'
        : name === 'NotFoundError' ? 'NO_CAMERA'
          : err instanceof Error ? err.message : String(err);
    console.warn('[guard] photo failed:', error);
    return { ok: false, error };
  } finally {
    if (timer !== null) clearTimeout(timer);
    // The camera Sentinel opened is closed on every path, a late one included.
    const pending = opening as Promise<MediaStream> | null;
    if (own) (own as MediaStream).getTracks().forEach(t => t.stop());
    else if (pending) void pending.then(s => s.getTracks().forEach(t => t.stop()), () => undefined);
  }
}
