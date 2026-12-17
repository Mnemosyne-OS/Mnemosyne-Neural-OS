// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureLiveView — the video-plus-overlay-plus-readout block shared by
 * `GesturePracticeCard.tsx` (the camera view tile) and
 * `GestureCalibrationPanel.tsx` (doc 106 §19-20).
 * Pulled out once a second consumer needed it, rather than copied — the
 * coordinate trick in the overlay draw (see below) is exactly the kind of
 * thing a copy would eventually get subtly wrong in one of the two places.
 *
 * ⚠️ NOT what the immersive walkthrough uses (doc 106 §26). That one draws
 * the hand at screen size and has to put the camera's aspect ratio back
 * (`handSkeleton.ts`) — a small overlay whose canvas matches its own video
 * gets away without it, and merging the two would drag that correction into
 * a place where it is a no-op waiting to be misread.
 *
 * Mount it only while it should be showing something — it subscribes to the
 * engine's shared stream (gestureDebugStatus.ts) for as long as it exists,
 * and unsubscribes on unmount. There is no internal "closed" state: the
 * caller controls visibility by mounting or not.
 *
 * @module components/canvas/gesture/GestureLiveView
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { DEFAULT_GESTURE_CONFIG, type HandSample } from './gestureIntent';
import { pinchStateOf } from './frameOwner';
import {
  getGestureDebugStream, GESTURE_DEBUG_STREAM_EVENT,
  GESTURE_DEBUG_FRAME_EVENT, type GestureDebugFrame,
} from './gestureDebugStatus';
import { getGestureEngineStatus, GESTURE_ENGINE_STATUS_EVENT, type GestureEngineStatus } from './gestureEngineStatus';

/**
 * A canvas cannot paint `var(--x)` — the theme's token is resolved here at
 * draw time, with the colour it used to hard-code as the fallback for a
 * document where the token is not defined (a test, a detached frame).
 */
function cssToken(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function confidenceColor(c: number): string {
  if (c >= 0.8) return cssToken('--accent-success-text', 'hsl(140,70%,55%)');
  if (c >= 0.5) return cssToken('--accent-warning-text', 'hsl(45,90%,55%)');
  return cssToken('--accent-danger-text', 'hsl(0,80%,60%)');
}

/**
 * One hand's readout: whether its pinch counts as closed/open/unknown by the
 * thresholds THE ENGINE IS ACTUALLY USING this frame.
 *
 * 🚨 They arrive on the frame rather than being imported. This function used
 * to read `DEFAULT_GESTURE_CONFIG` directly, which silently ignored personal
 * calibration: a human who had measured their own pinch was shown a verdict
 * the engine did not share, on the very screen that exists to explain the
 * engine. The defaults remain only as the fallback for a frame published
 * before the thresholds field existed.
 */
/**
 * Which one-hand pose the detectors read on this hand: the three fingers
 * (pad), the V (scroll), none, or could not tell. 🎭 « Could not tell » is
 * not « none »: it is the answer a half-hidden finger gets, and the one to
 * look for when a pose is not recognised.
 */
function poseLabel(hand: HandSample, t: (k: string) => string): string {
  if (hand.fist === true) return t('gestures.test.poseFist');
  if (hand.threeFingers === true) return t('gestures.test.poseThree');
  if (hand.twoFingers === true) return t('gestures.test.poseV');
  if (hand.threeFingers === null || hand.twoFingers === null) return t('gestures.test.poseUnknown');
  return t('gestures.test.poseNone');
}

function pinchLabel(
  pinch: number | null | undefined,
  thresholds: { pinchClose: number; pinchOpen: number },
  t: (k: string) => string,
): string {
  switch (pinchStateOf(pinch, thresholds.pinchClose, thresholds.pinchOpen)) {
    case 'closed': return t('gestures.test.pinchClosed');
    case 'open': return t('gestures.test.pinchOpenLabel');
    case 'between': return t('gestures.test.pinchBetween');
    default: return t('gestures.test.pinchUnknown');
  }
}

export interface GestureLiveViewProps {
  width?: number;
  height?: number;
  /** Show the "mode: tracking/grabbing/…" line — off by default in the
   *  tutorial, which names the expected outcome itself and would otherwise
   *  say the same thing twice in different words. */
  showMode?: boolean;
}

/**
 * The camera image with the tracked hands drawn over it, coloured by
 * confidence and pinch state against the thresholds in force.
 */
export default function GestureLiveView({ width = 360, height = 270, showMode = true }: GestureLiveViewProps) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [engineStatus, setEngineStatus] = useState<GestureEngineStatus>(getGestureEngineStatus);
  const [frame, setFrame] = useState<GestureDebugFrame | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(getGestureDebugStream);
  const hasStream = stream !== null;

  // The shared stream — follow whenever it changes, including one already
  // live before this view mounted (a late reader must not read as "no camera").
  useEffect(() => {
    const onStream = (e: Event) => setStream((e as CustomEvent<MediaStream | null>).detail);
    window.addEventListener(GESTURE_DEBUG_STREAM_EVENT, onStream);
    return () => window.removeEventListener(GESTURE_DEBUG_STREAM_EVENT, onStream);
  }, []);

  // 🚨 Attached in an effect keyed on the stream, AFTER the <video> exists.
  // The stream used to be assigned in the same tick that first rendered the
  // element, so a camera that came up after this view mounted (or came back
  // after a camera switch) was never attached: a black preview under "camera
  // live". Now the element mounts on the state change and this effect runs on
  // the mounted element.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    if (!stream) return;
    // 🪤 `play()` does not always return a promise (doc 106 §6): guard the
    // `.catch` rather than assume it.
    try {
      const p = video.play() as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') {
        p.catch(err => console.warn('[GESTURE LIVE VIEW] preview play refused:', err));
      }
    } catch (err) {
      console.warn('[GESTURE LIVE VIEW] preview play refused:', err);
    }
  }, [stream]);

  useEffect(() => {
    const onStatus = (e: Event) => setEngineStatus((e as CustomEvent<GestureEngineStatus>).detail);
    window.addEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
    return () => window.removeEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
  }, []);

  // The overlay — redrawn on every analysed camera frame.
  useEffect(() => {
    const onFrame = (e: Event) => setFrame((e as CustomEvent<GestureDebugFrame>).detail);
    window.addEventListener(GESTURE_DEBUG_FRAME_EVENT, onFrame);
    return () => window.removeEventListener(GESTURE_DEBUG_FRAME_EVENT, onFrame);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    for (const hand of frame?.hands ?? []) {
      // x/y are ALREADY mirrored (handObservation.ts) to match a natural
      // "my right hand moves the dot right" reading — drawn HERE with no
      // canvas transform of its own, which is what makes the dot land in
      // the same place the CSS-mirrored <video> shows that hand.
      const x = hand.x * w, y = hand.y * h;
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fillStyle = confidenceColor(hand.confidence);
      ctx.globalAlpha = 0.85;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.font = '11px sans-serif';
      ctx.fillStyle = cssToken('--text-on-accent', '#fff');
      ctx.fillText(hand.pinch === null ? '?' : hand.pinch.toFixed(3), x + 14, y + 4);
    }
  }, [frame]);

  const hint: React.CSSProperties = { fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 };
  // A frame published before the thresholds travelled with it falls back to
  // the built-in pair — the same numbers the engine would have used anyway.
  const thresholds = {
    pinchClose: frame?.pinchClose ?? DEFAULT_GESTURE_CONFIG.pinchClose,
    pinchOpen: frame?.pinchOpen ?? DEFAULT_GESTURE_CONFIG.pinchOpen,
  };

  return (
    <div>
      {!hasStream ? (
        <p style={hint}>{t('gestures.test.waitingStream')}</p>
      ) : (
        <div style={{ position: 'relative', width: '100%', maxWidth: `${width}px` }}>
          <video
            ref={videoRef}
            muted
            playsInline
            style={{
              width: '100%', borderRadius: '8px', display: 'block',
              border: '1px solid var(--border-subtle)', transform: 'scaleX(-1)',
            }}
          />
          <canvas
            ref={canvasRef}
            width={width}
            height={height}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
          />
        </div>
      )}
      <div style={{ marginTop: '8px', display: 'grid', gap: '4px' }}>
        {showMode && (
          <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
            {t('gestures.test.mode')} <strong style={{ color: 'var(--text-primary)' }}>{engineStatus.kind}</strong>
          </span>
        )}
        {(frame?.droppedByFace ?? 0) > 0 && (
          <span data-testid="gesture-live-face-dropped" style={{ fontSize: '11px', color: 'var(--accent-warning-text)' }}>
            {t('gestures.test.droppedByFace', { count: frame?.droppedByFace ?? 0 })}
          </span>
        )}
        {(frame?.hands ?? []).length === 0 ? (
          <span style={hint}>{t('gestures.test.noHands')}</span>
        ) : (
          (frame?.hands ?? []).map((hand: HandSample, i: number) => (
            <span key={i} style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
              {t('gestures.test.hand')} {i + 1}: {t('gestures.test.confidence')} {(hand.confidence * 100).toFixed(0)}% ·{' '}
              {t('gestures.test.pinch')} {hand.pinch === null || hand.pinch === undefined ? '—' : hand.pinch.toFixed(3)}{' '}
              ({pinchLabel(hand.pinch, thresholds, t)}) ·{' '}
              {/* 🎭 The palm span is the measurement that would correct
                  handObservation's REFERENCE_HAND_SCALE, which is reasoned and
                  not measured. Printed rather than described, so nobody has to
                  take that constant on trust. An unmeasured palm shows a dash,
                  never a zero. */}
              {t('gestures.test.palm')} {hand.handScale === null || hand.handScale === undefined ? '—' : hand.handScale.toFixed(3)}
              {/* Thumb to middle fingertip, measured on a real hand. */}
              {' · '}{t('gestures.test.middle')} {hand.middlePinch === null || hand.middlePinch === undefined ? '—' : hand.middlePinch.toFixed(3)}
              {' · '}{t('gestures.test.pose')} <span data-testid="gesture-live-pose">{poseLabel(hand, t)}</span>
            </span>
          ))
        )}
      </div>
    </div>
  );
}
