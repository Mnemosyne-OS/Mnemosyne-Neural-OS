// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CaptureRewindApp — the hidden recorder page of the capture rewind
 * (doc 220 §9). Main opens it (`?captureRewind=1&w=&h=`) in a window that is
 * never shown, on its own session; the one screen request it makes is the
 * only one that session grants.
 *
 * It keeps the last seconds of that screen as JPEG frames in memory
 * (RewindRecorder), answers main's asks, and closes itself when the stream
 * ends — main then switches the rewind off and says why.
 *
 * @module components/captures/CaptureRewindApp
 */
import { useEffect } from 'react';
import { RewindRecorder, TICK_MS, type Grab } from './rewindRecorder';
import { REWIND_FPS } from './rewindRing';

const JPEG_QUALITY = 0.8;

interface FrameGrabber { grabFrame(): Promise<ImageBitmap> }
type ImageCaptureCtor = new (track: MediaStreamTrack) => FrameGrabber;

async function jpegOf(source: CanvasImageSource, width: number, height: number): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('NO_CANVAS');
  ctx.drawImage(source, 0, 0, width, height);
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * How a frame is taken from the track: ImageCapture when the browser has it
 * (it reads the track itself, whatever a hidden window paints), else a video
 * element that is never shown.
 */
function grabberFor(track: MediaStreamTrack, stream: MediaStream): () => Promise<Grab | null> {
  const IC = (window as unknown as { ImageCapture?: ImageCaptureCtor }).ImageCapture;
  if (IC) {
    const ic = new IC(track);
    return async () => {
      const bmp = await ic.grabFrame();
      return { width: bmp.width, height: bmp.height, jpeg: () => jpegOf(bmp, bmp.width, bmp.height), close: () => bmp.close() };
    };
  }
  const video = document.createElement('video');
  video.muted = true;
  video.srcObject = stream;
  void video.play().catch((err: unknown) => console.warn('[rewind] video play refused:', err));
  return async () => {
    if (video.readyState < 2 || !video.videoWidth) return null;
    const w = video.videoWidth;
    const h = video.videoHeight;
    return { width: w, height: h, jpeg: () => jpegOf(video, w, h) };
  };
}

let started: Promise<void> | null = null;

/**
 * Starts the recorder once for the life of the page. Not tied to an effect's
 * cleanup: StrictMode runs effects twice, and a second screen request would be
 * refused (main grants ONE), which would close the recorder. The page lives as
 * long as its hidden window; closing the window ends the stream and the loop.
 */
function startRewindRecorder(): Promise<void> {
  started ??= (async () => {
    const api = window.mnemo.captures.rewindRecorder;
    const params = new URLSearchParams(window.location.search);
    const w = Number(params.get('w')) || undefined;
    const h = Number(params.get('h')) || undefined;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: REWIND_FPS, max: REWIND_FPS }, ...(w ? { width: { ideal: w } } : {}), ...(h ? { height: { ideal: h } } : {}) },
        audio: false,
      });
    } catch (err) {
      console.warn('[rewind] the screen was not granted:', err);
      window.close();
      return;
    }
    const track = stream.getVideoTracks()[0];
    if (!track) { window.close(); return; }
    // The stream ended (screen gone, OS stopped it): main switches the rewind off.
    track.addEventListener('ended', () => window.close());
    const rec = new RewindRecorder({
      grab: grabberFor(track, stream),
      now: Date.now,
      stats: (st) => api.stats(st),
      reply: (id, data) => api.reply(id, data),
    });
    api.onAsk((ask) => rec.answer(ask));
    const timer = setInterval(() => { void rec.tick(); }, TICK_MS);
    window.addEventListener('pagehide', () => {
      clearInterval(timer);
      stream.getTracks().forEach((t) => t.stop());
    });
  })();
  return started;
}

/** The recorder page: nothing on screen, it is never shown. */
export default function CaptureRewindApp() {
  useEffect(() => {
    void startRewindRecorder();
  }, []);
  return <div data-testid="capture-rewind" />;
}
