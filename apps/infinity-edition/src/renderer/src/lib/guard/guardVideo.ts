// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/guard/guardVideo.ts — Sentinel's eyes (doc 152 §21.5): the camera held
 * open while armed, a small grey frame read five times a second for the
 * motion detector, and the short clip an incident carries.
 *
 * Only through the camera gate of doc 106 (the caller asks main first, at the
 * arming): Sentinel has no camera switch of its own. When the gesture engine
 * already holds the webcam, Sentinel reads THAT stream and leaves it running
 * (a second getUserMedia can fail "busy" on Windows); otherwise it opens its
 * own and closes it on every path.
 *
 * Nothing is written while nothing happens: frames are read in memory and
 * dropped. Only {@link VideoWatch.recordClip} keeps something, for an incident.
 *
 * @module lib/guard/guardVideo
 */
import { getGestureDebugStream } from '../../components/canvas/gesture/gestureDebugStatus';
import { MOTION_H, MOTION_W, MotionDetector, SENSITIVITY, toGray, type MotionVerdict } from './guardMotion';

/** Rule 9: the camera opens within this, or it does not. */
export const OPEN_MS = 10_000;
/** Five frames a second: enough for a person walking, little for the machine. */
export const FRAME_MS = 200;
/** The longest clip main accepts; a bigger one is refused there by name. */
export const MAX_CLIP_BYTES = 25 * 1024 * 1024;
/** ~1.5 Mbit/s: a 30 s clip stays near 6 MB. */
const CLIP_BITS = 1_500_000;
/** Chromium records MP4 (H.264) since 126; WebM otherwise. MP4 plays in a Telegram bubble. */
const CLIP_TYPES = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'] as const;

export type VideoClip = { bytes: Uint8Array; mime: 'video/mp4' | 'video/webm' };

export interface VideoWatch {
  /** The stream the photos of an incident may be taken on. */
  readonly stream: MediaStream;
  /** Records `ms` of video from now. Never throws: null when it could not. */
  recordClip(ms: number): Promise<VideoClip | null>;
  /** Ends the clip being recorded now (a disarm): what was recorded is kept. */
  finishClip(): void;
  stop(): void;
}

export class VideoWatchFailed extends Error {
  constructor(readonly code: 'CAMERA_REFUSED' | 'CAMERA_BUSY' | 'NO_CAMERA' | 'TIMEOUT' | 'CAMERA_FAILED') {
    super(code);
    this.name = 'VideoWatchFailed';
  }
}

/** The stream Sentinel watches with now, for the photos (guardPhoto). */
let watching: MediaStream | null = null;
export function sentinelStream(): MediaStream | null {
  return watching && watching.getVideoTracks().some(t => t.readyState === 'live') ? watching : null;
}

/** The first recording type this Chromium accepts. */
export function pickClipType(supported: (t: string) => boolean): string | null {
  return CLIP_TYPES.find(t => supported(t)) ?? null;
}

function errorCode(err: unknown): VideoWatchFailed['code'] {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
  if (name === 'NotAllowedError') return 'CAMERA_REFUSED';
  if (name === 'NotReadableError') return 'CAMERA_BUSY';
  if (name === 'NotFoundError') return 'NO_CAMERA';
  return err instanceof Error && err.message === 'TIMEOUT' ? 'TIMEOUT' : 'CAMERA_FAILED';
}

async function openStream(): Promise<{ stream: MediaStream; own: boolean }> {
  const shared = getGestureDebugStream();
  if (shared && shared.getVideoTracks().some(t => t.readyState === 'live')) return { stream: shared, own: false };
  let timer: ReturnType<typeof setTimeout> | null = null;
  const opening = navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  try {
    const stream = await Promise.race([
      opening,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('TIMEOUT')), OPEN_MS); }),
    ]);
    return { stream, own: true };
  } catch (err) {
    // A camera that opens after the deadline belongs to nobody: closed at once.
    void opening.then(s => s.getTracks().forEach(t => t.stop()), () => undefined);
    throw new VideoWatchFailed(errorCode(err));
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * Opens the eyes. `onFrame` hears every verdict (the gaze, the share that
 * moved); a trigger is in it. Throws {@link VideoWatchFailed} when the camera
 * does not open: the caller arms on sound alone and says so.
 */
export async function startVideoWatch(opts: {
  sensitivity: GuardSettings['motionSensitivity'];
  onFrame: (v: MotionVerdict) => void;
  /** The camera's track ended on its own (unplugged, the gesture engine closed it). */
  onEnded?: () => void;
}): Promise<VideoWatch> {
  const { stream, own } = await openStream();
  watching = stream;
  let finishing: (() => void) | null = null;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  const canvas = document.createElement('canvas');
  canvas.width = MOTION_W;
  canvas.height = MOTION_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const detector = new MotionDetector(SENSITIVITY[opts.sensitivity]);
  const gray = new Uint8Array(MOTION_W * MOTION_H);
  let stopped = false;
  // Rule 9: a preview that never starts does not hold the arming; the frames say what they get.
  let playTimer: ReturnType<typeof setTimeout> | null = null;
  try {
    await Promise.race([
      video.play(),
      new Promise<void>((_, reject) => { playTimer = setTimeout(() => reject(new Error('PLAY_TIMEOUT')), 5_000); }),
    ]);
  } catch (err) {
    console.warn('[guard] the camera preview did not start, frames may stay black:', err);
  } finally {
    if (playTimer !== null) clearTimeout(playTimer);
  }
  const timer = setInterval(() => {
    if (stopped || !ctx || video.readyState < 2) return;
    try {
      ctx.drawImage(video, 0, 0, MOTION_W, MOTION_H);
      toGray(ctx.getImageData(0, 0, MOTION_W, MOTION_H).data, gray);
      opts.onFrame(detector.feed(gray));
    } catch (err) {
      console.warn('[guard] a camera frame could not be read:', err);
    }
  }, FRAME_MS);

  // Never a watch that silently reads nothing: a track that ends is said (rule 7).
  const onTrackEnded = () => {
    if (stopped) return;
    console.warn('[guard] the camera track ended while watching');
    opts.onEnded?.();
  };
  stream.getVideoTracks().forEach(t => t.addEventListener('ended', onTrackEnded));

  const stop = () => {
    if (stopped) return;
    stopped = true;
    finishing?.();
    stream.getVideoTracks().forEach(t => t.removeEventListener('ended', onTrackEnded));
    clearInterval(timer);
    video.pause();
    video.srcObject = null;
    if (watching === stream) watching = null;
    // The gesture engine's stream is left running: it is not Sentinel's to close.
    if (own) stream.getTracks().forEach(t => t.stop());
  };

  const recordClip = async (ms: number): Promise<VideoClip | null> => {
    if (stopped || typeof MediaRecorder === 'undefined') return null;
    const type = pickClipType(t => MediaRecorder.isTypeSupported(t));
    if (!type) {
      console.warn('[guard] no video type this Chromium can record');
      return null;
    }
    try {
      const rec = new MediaRecorder(new MediaStream(stream.getVideoTracks()), { mimeType: type, videoBitsPerSecond: CLIP_BITS });
      const parts: Blob[] = [];
      let size = 0;
      rec.ondataavailable = e => {
        if (e.data.size === 0) return;
        if (size + e.data.size > MAX_CLIP_BYTES) {
          // Said, never a silent cut: the clip ends here, shorter than asked.
          console.warn(`[guard] video clip stopped at ${Math.round(size / 1e6)} MB, the limit`);
          if (rec.state !== 'inactive') rec.stop();
          return;
        }
        parts.push(e.data);
        size += e.data.size;
      };
      const done = new Promise<void>(resolve => { rec.onstop = () => resolve(); });
      rec.start(1_000);
      // The clip's length, or less when a disarm finishes it (finishClip / stop).
      await new Promise<void>(r => {
        const id = setTimeout(() => { finishing = null; r(); }, ms);
        finishing = () => { clearTimeout(id); finishing = null; r(); };
      });
      if (rec.state !== 'inactive') rec.stop();
      // Rule 9: a recorder that never says it stopped does not hold the report.
      let stopTimer: ReturnType<typeof setTimeout> | null = null;
      try {
        await Promise.race([done, new Promise(r => { stopTimer = setTimeout(r, 3_000); })]);
      } finally {
        if (stopTimer !== null) clearTimeout(stopTimer);
      }
      if (parts.length === 0) return null;
      const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
      return { bytes, mime: type.startsWith('video/mp4') ? 'video/mp4' : 'video/webm' };
    } catch (err) {
      console.warn('[guard] the video clip could not be recorded:', err);
      return null;
    }
  };

  return { stream, recordClip, finishClip: () => finishing?.(), stop };
}
