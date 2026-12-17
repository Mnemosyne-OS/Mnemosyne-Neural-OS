// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImmersiveHandsStage — the full-screen black stage with your own hands drawn
 * large over it (doc 106 §26), as a shell any gesture screen can live in.
 *
 * Pulled out of GestureImmersiveTutorial on 2026-10-01. Tony, comparing the
 * tutorial with the camera view in Settings: « je veux comme le screen 1, et
 * ce mode où l'on voit la cam fusionne tout ça ». The tutorial, the shape
 * meter and the pinch calibration now share this one stage (GestureStudio),
 * instead of the last two living in a Settings card over a camera image.
 *
 * What the stage owns, unchanged from the tutorial it came from:
 *  - the skeleton request (`acquireGestureLandmarks`) for as long as it is up;
 *  - the shared camera stream, never a second getUserMedia;
 *  - 🎭 nothing drawn until the camera's aspect ratio is known (handSkeleton);
 *  - frames in a ref, drawn on the stage's own animation frame (rule 13);
 *  - the camera image hidden, a corner preview behind the eye button;
 *  - Escape and the close button leave, a click on the background does not.
 *
 * Its content reads what the stage knows through `useImmersiveStage`
 * (immersiveStageContext.ts).
 *
 * @module components/canvas/gesture/ImmersiveHandsStage
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Eye, EyeOff } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import {
  getGestureEngineStatus, GESTURE_ENGINE_STATUS_EVENT, type GestureEngineStatus,
} from './gestureEngineStatus';
import {
  getGestureDebugStream, GESTURE_DEBUG_STREAM_EVENT,
  GESTURE_DEBUG_FRAME_EVENT, acquireGestureLandmarks, releaseGestureLandmarks,
  type GestureDebugFrame,
} from './gestureDebugStatus';
import { drawHands, prepareCanvas } from './handDraw';
import { PAD_ZONE } from './gesturePadStatus';
import { ImmersiveStageContext } from './immersiveStageContext';
import { acquireGestureStudio, releaseGestureStudio, GESTURE_BUTTON_ATTR } from './gestureStudioStatus';
import { getGestureCursor, GESTURE_CURSOR_EVENT, type GestureCursor } from './gestureCursorStatus';

/** Above the canvas, every window and the pad (14000). */
const IMMERSIVE_Z = 14500;

/** Set on the studio button the hand rests on; `--gesture-hold` is 0..1. */
const AIMED_ATTR = 'data-gesture-aimed';
const AIMED_CSS = `
[${AIMED_ATTR}] {
  outline: 3px solid hsl(140, 70%, 60%);
  outline-offset: 3px;
  background-image: linear-gradient(90deg, hsla(140, 70%, 55%, 0.45) calc(var(--gesture-hold, 0) * 100%), transparent 0) !important;
}`;

export interface ImmersiveHandsStageProps {
  /** Read by assistive tech as the dialog's name. */
  label: string;
  /** Top-left: a small caps line above the title (a step counter, a mode). */
  kicker?: React.ReactNode;
  title: React.ReactNode;
  /** Top-centre: the studio's mode tabs. */
  headerCenter?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * The stage: hands drawn full screen, a header, and the screen's own content
 * laid out in a column below it.
 */
export default function ImmersiveHandsStage({ label, kicker, title, headerCenter, onClose, children }: ImmersiveHandsStageProps) {
  const { t } = useI18n();
  const [showPreview, setShowPreview] = useState(false);
  const [engineStatus, setEngineStatus] = useState<GestureEngineStatus>(getGestureEngineStatus);
  const [hasStream, setHasStream] = useState(() => getGestureDebugStream() !== null);
  const [aspect, setAspect] = useState<number | null>(null);
  const [handsSeen, setHandsSeen] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  /** The latest frame, in a ref: 30 setStates a second would re-render the
   *  whole stage to change one canvas. */
  const frameRef = useRef<GestureDebugFrame | null>(null);

  useEffect(() => {
    acquireGestureLandmarks();
    return () => releaseGestureLandmarks();
  }, []);

  // 🚨 While the stage is up, gestures act on nothing behind it
  // (gestureStudioStatus): Tony touched the dashboard through the tutorial.
  useEffect(() => {
    acquireGestureStudio();
    return () => releaseGestureStudio();
  }, []);

  // Where the hand aims, and how far the rest on a button has gone: the
  // engine's own cursor sits under this layer, so the stage draws its own.
  const [cursor, setCursor] = useState<GestureCursor>(getGestureCursor);
  useEffect(() => {
    const onCursor = (e: Event) => setCursor((e as CustomEvent<GestureCursor>).detail);
    window.addEventListener(GESTURE_CURSOR_EVENT, onCursor);
    return () => window.removeEventListener(GESTURE_CURSOR_EVENT, onCursor);
  }, []);

  // The aimed button fills from left to right while the hand rests on it
  // (2026-10-01: « faut l'indiquer »): a ring at the fingertip was too small
  // to read as « this button is about to be pressed ».
  useEffect(() => {
    const id = cursor.visible ? cursor.hoverTargetId : null;
    const el = id === null ? null
      : document.querySelector<HTMLElement>(`[${GESTURE_BUTTON_ATTR}="${CSS.escape(id)}"]`);
    if (!el) return;
    el.setAttribute(AIMED_ATTR, '');
    el.style.setProperty('--gesture-hold', String(Math.min(1, Math.max(0, cursor.holdProgress))));
    return () => {
      el.removeAttribute(AIMED_ATTR);
      el.style.removeProperty('--gesture-hold');
    };
  }, [cursor]);

  useEffect(() => {
    const attach = (stream: MediaStream | null) => {
      setHasStream(stream !== null);
      if (!stream) { setAspect(null); return; }
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      // 🪤 A try, not `.catch()`: play() does not return a promise everywhere.
      try {
        void video.play()?.catch((err: unknown) => console.warn('[GESTURE STAGE] preview play refused:', err));
      } catch (err) {
        console.warn('[GESTURE STAGE] preview play threw:', err);
      }
    };
    attach(getGestureDebugStream());
    const onStream = (e: Event) => attach((e as CustomEvent<MediaStream | null>).detail);
    window.addEventListener(GESTURE_DEBUG_STREAM_EVENT, onStream);
    return () => window.removeEventListener(GESTURE_DEBUG_STREAM_EVENT, onStream);
  }, []);

  const readAspect = useCallback(() => {
    const video = videoRef.current;
    if (!video?.videoWidth || !video.videoHeight) return;
    setAspect(video.videoWidth / video.videoHeight);
  }, []);

  // React hears about a frame only when « is a hand in it » changes.
  useEffect(() => {
    const onFrame = (e: Event) => {
      const frame = (e as CustomEvent<GestureDebugFrame>).detail;
      frameRef.current = frame;
      const seen = frame.hands.length > 0;
      setHandsSeen(prev => (prev === seen ? prev : seen));
    };
    window.addEventListener(GESTURE_DEBUG_FRAME_EVENT, onFrame);
    return () => window.removeEventListener(GESTURE_DEBUG_FRAME_EVENT, onFrame);
  }, []);

  useEffect(() => {
    const onStatus = (e: Event) => setEngineStatus((e as CustomEvent<GestureEngineStatus>).detail);
    window.addEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
    return () => window.removeEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
  }, []);

  // The overlay loop. Rule 13: cancelled in the cleanup, without exception.
  useEffect(() => {
    if (aspect === null) return;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;

      const { width, height } = prepareCanvas(canvas, ctx);
      // Through the comfort zone the engine aims with: the drawn index
      // fingertip sits exactly on the studio cursor.
      drawHands(ctx, frameRef.current, { width, height, aspect, zone: PAD_ZONE });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [aspect]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  useEffect(() => { panelRef.current?.focus(); }, []);

  return createPortal(
    <ImmersiveStageContext.Provider value={{ engineStatus, hasStream, aspect, handsSeen }}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        // The canvas pan underneath would otherwise take this press as a drag.
        onPointerDown={e => e.stopPropagation()}
        style={{
          position: 'fixed', inset: 0, zIndex: IMMERSIVE_Z,
          // Near-black rather than a blur of the app: nothing else to look at.
          background: 'radial-gradient(ellipse at 50% 45%, #10101a 0%, #050508 70%)',
          display: 'flex', flexDirection: 'column',
          fontFamily: 'var(--font-family)', color: '#f4f4f8',
          outline: 'none', overflow: 'hidden',
        }}
      >
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          // Above the tutorial's practice board (z 0), under the text (z 2).
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 1 }}
        />
        {/* Mounted whether or not it is shown: its size is what makes the
            overlay drawable at all. Never display:none (no metadata then). */}
        <video
          ref={videoRef}
          muted
          playsInline
          onLoadedMetadata={readAspect}
          onResize={readAspect}
          style={{
            position: 'absolute', right: 20, bottom: 20, width: 200,
            borderRadius: 10, border: '1px solid rgba(255,255,255,0.14)',
            transform: 'scaleX(-1)',
            opacity: showPreview ? 0.75 : 0,
            pointerEvents: 'none',
            zIndex: 1,
          }}
        />

        <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'flex-start', gap: 16, padding: '22px 26px' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            {kicker !== undefined && (
              <div style={{ fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.42)' }}>
                {kicker}
              </div>
            )}
            <h2 style={{ margin: '6px 0 0', fontSize: 15, fontWeight: 600, letterSpacing: '0.01em' }}>{title}</h2>
            <p style={{ margin: '4px 0 0', fontSize: 11.5, color: 'rgba(255,255,255,0.45)' }}>{t('gestures.studio.pointHint')}</p>
          </div>
          {headerCenter && <div style={{ display: 'flex', justifyContent: 'center' }}>{headerCenter}</div>}
          <div style={{ flex: 1, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              onClick={() => setShowPreview(v => !v)}
              aria-pressed={showPreview}
              aria-label={t('gestures.tutorial.togglePreview')}
              style={stageGhostBtn}
            >
              {showPreview ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
            <button type="button" data-gesture-button="close" onClick={onClose} aria-label={t('gestures.tutorial.close')} style={stageGhostBtn}>
              <X size={16} />
            </button>
          </div>
        </div>

        <style>{AIMED_CSS}</style>
        {children}

        {/* The aim: a dot where the hand points, a ring that fills while it
            rests on a button. Above everything, never catching a click. */}
        {cursor.visible && (
          <svg
            aria-hidden="true"
            data-testid="gesture-studio-aim"
            width={44}
            height={44}
            style={{ position: 'fixed', left: cursor.screenX - 22, top: cursor.screenY - 22, pointerEvents: 'none', zIndex: 3 }}
          >
            <circle cx={22} cy={22} r={7} fill="#fff" stroke="hsl(265, 85%, 60%)" strokeWidth={2.5} />
            {cursor.hoverTargetId !== null && (
              <circle
                cx={22} cy={22} r={17} fill="none" stroke="hsl(140, 70%, 60%)" strokeWidth={3}
                strokeDasharray={`${2 * Math.PI * 17 * Math.min(1, Math.max(0, cursor.holdProgress))} ${2 * Math.PI * 17}`}
                transform="rotate(-90 22 22)"
              />
            )}
          </svg>
        )}
      </div>
    </ImmersiveStageContext.Provider>,
    document.body,
  );
}

const stageGhostBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  width: 30, height: 30, flexShrink: 0,
  background: 'transparent', border: '1px solid rgba(255,255,255,0.16)',
  borderRadius: 8, color: 'rgba(255,255,255,0.66)', cursor: 'pointer',
};
