// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureCalibrationPanel — the measuring half of "apprentissage" (doc 106
 * §15, §18): two short captures (pinch closed, pinch open) turned into a
 * personal pair of thresholds via `pinchCalibration.ts`, replacing
 * gestureIntent.ts's built-in guesses with a number this human's own hand
 * actually produced.
 *
 * 🚨 Samples come from the SAME debug frame feed the test screen and the
 * tutorial already read (gestureDebugStatus.ts) — no second detector, no
 * second camera. A capture window collects every `hand.pinch` reading from
 * the most confident hand for ~1.2s and takes the MEDIAN, not the mean — one
 * stray occluded-finger frame must not shift the whole calibration.
 *
 * @module components/canvas/gesture/GestureCalibrationPanel
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { panelCard, panelBtn } from '../../settings/panelStyles';
import GestureLiveView from './GestureLiveView';
import { GESTURE_DEBUG_FRAME_EVENT, type GestureDebugFrame } from './gestureDebugStatus';
import { median, deriveThresholds } from './pinchCalibration';

/** How long a single capture window listens, in ms — long enough to outlast
 *  a brief occlusion, short enough that holding a pose does not feel like a
 *  chore. 🎭 Not tuned against a real camera, same honesty as every other
 *  timing constant in this channel (doc 106 §9, §15). */
const CAPTURE_MS = 1200;

/** Seconds before a capture starts: time for a hand that aimed at the button
 *  (the gesture studio) to go back into the pose. */
const COUNTDOWN_S = 3;

type Step = 'closed' | 'open' | 'review';

export interface GestureCalibrationPanelProps {
  enabled: boolean;
  calibration: GesturePinchCalibration | null;
  onSave: (c: GesturePinchCalibration) => void;
  onReset: () => void;
  /**
   * Rendered inside Settings' practice card: no card of its own, no open
   * button, already open. Unmounting is what closes it there, which also
   * stops a capture in flight (the cleanup effect below).
   */
  embedded?: boolean;
  /** No camera view of its own: the gesture studio's stage already draws
   *  the hands full screen. */
  hideLiveView?: boolean;
}

/**
 * The two-capture pinch calibration (closed, then open). Saves a
 * palm-normalised pair through `onSave`, or asks `onReset` for the defaults.
 */
export default function GestureCalibrationPanel({ enabled, calibration, onSave, onReset, embedded = false, hideLiveView = false }: GestureCalibrationPanelProps) {
  const { t } = useI18n();
  const [openState, setOpen] = useState(false);
  const open = embedded || openState;
  const [step, setStep] = useState<Step>('closed');
  const [closedSample, setClosedSample] = useState<number | null>(null);
  const [openSample, setOpenSample] = useState<number | null>(null);
  const [capturing, setCapturing] = useState(false);
  /** Seconds left before the capture listens, or null. */
  const [countdown, setCountdown] = useState<number | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const samples = useRef<number[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listenerRef = useRef<((e: Event) => void) | null>(null);

  useEffect(() => {
    if (!enabled) setOpen(false);
  }, [enabled]);

  const stopCapture = useCallback(() => {
    if (listenerRef.current) window.removeEventListener(GESTURE_DEBUG_FRAME_EVENT, listenerRef.current);
    listenerRef.current = null;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = null;
    setCountdown(null);
    setCapturing(false);
  }, []);

  // The capture must not outlive the panel — same "a camera signal must not
  // keep being read after nobody is watching" rule as everywhere else here.
  useEffect(() => stopCapture, [stopCapture]);

  // Nor outlive the panel being COLLAPSED — closing it does not unmount this
  // component (only GestureLiveView, which owns no timer), so a capture in
  // flight would otherwise keep sampling into a hidden panel.
  useEffect(() => { if (!open) stopCapture(); }, [open, stopCapture]);

  const listen = useCallback((target: 'closed' | 'open') => {
    samples.current = [];
    const onFrame = (e: Event) => {
      const frame = (e as CustomEvent<GestureDebugFrame>).detail;
      const hand = [...frame.hands].sort((a, b) => b.confidence - a.confidence)[0];
      if (hand && hand.pinch !== null && Number.isFinite(hand.pinch)) samples.current.push(hand.pinch);
    };
    listenerRef.current = onFrame;
    window.addEventListener(GESTURE_DEBUG_FRAME_EVENT, onFrame);
    timerRef.current = setTimeout(() => {
      stopCapture();
      const m = median(samples.current);
      if (m === null) {
        setCaptureError(t('gestures.calibrate.noSamples'));
        return;
      }
      if (target === 'closed') { setClosedSample(m); setStep('open'); }
      else { setOpenSample(m); setStep('review'); }
    }, CAPTURE_MS);
  }, [stopCapture, t]);

  /** Capture pressed: count down, then listen. */
  const startCapture = useCallback((target: 'closed' | 'open') => {
    setCaptureError(null);
    setCapturing(true);
    let left = COUNTDOWN_S;
    setCountdown(left);
    tickRef.current = setInterval(() => {
      left -= 1;
      if (left > 0) { setCountdown(left); return; }
      if (tickRef.current) clearInterval(tickRef.current);
      tickRef.current = null;
      setCountdown(null);
      listen(target);
    }, 1000);
  }, [listen]);

  const restart = useCallback(() => {
    stopCapture();
    setClosedSample(null);
    setOpenSample(null);
    setCaptureError(null);
    setStep('closed');
  }, [stopCapture]);

  const derived = closedSample !== null && openSample !== null ? deriveThresholds(closedSample, openSample) : null;

  const hint: React.CSSProperties = { fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 };

  return (
    <div style={embedded ? undefined : panelCard}>
      {embedded ? (calibration && (
        <button
          type="button"
          data-gesture-button="calibrate-reset"
          onClick={() => { onReset(); restart(); }}
          style={{ ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: '4px', marginBottom: '10px' }}
        >
          <RotateCcw size={12} /> {t('gestures.calibrate.reset')}
        </button>
      )) : (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
        <div style={{ minWidth: 0 }}>
          <h3 style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
            {t('gestures.calibrate.title')}
          </h3>
          <p style={{ ...hint, marginTop: '4px' }}>
            {calibration ? t('gestures.calibrate.activeHint') : t('gestures.calibrate.hint')}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
          {calibration && (
            <button
              type="button"
              onClick={() => { onReset(); restart(); }}
              title={t('gestures.calibrate.reset')}
              style={{ ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
            >
              <RotateCcw size={12} />
            </button>
          )}
          {enabled && (
            <button type="button" onClick={() => { setOpen(v => !v); if (!open) restart(); }} style={panelBtn}>
              {open ? t('gestures.calibrate.close') : t('gestures.calibrate.open')}
            </button>
          )}
        </div>
      </div>
      )}

      {!enabled ? (
        <p style={{ ...hint, marginTop: '6px' }}>{t('gestures.calibrate.offHint')}</p>
      ) : open && (
        <div style={{ marginTop: embedded ? 0 : '10px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {!hideLiveView && <GestureLiveView width={360} height={240} showMode={false} />}

          {step !== 'review' ? (
            <>
              <p style={{ margin: 0, fontSize: '12.5px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                {step === 'closed' ? t('gestures.calibrate.stepClosed') : t('gestures.calibrate.stepOpen')}
              </p>
              <button
                type="button"
                data-gesture-button="calibrate-capture"
                onClick={() => startCapture(step === 'closed' ? 'closed' : 'open')}
                disabled={capturing}
                style={{ ...panelBtn, alignSelf: 'flex-start', opacity: capturing ? 0.6 : 1, cursor: capturing ? 'default' : 'pointer' }}
              >
                {countdown !== null ? t('gestures.meter.countdown', { n: countdown })
                  : capturing ? t('gestures.calibrate.capturing') : t('gestures.calibrate.capture')}
              </button>
              {captureError && <p style={{ ...hint, color: 'var(--accent-red, #e5484d)' }}>{captureError}</p>}
            </>
          ) : (
            <>
              {derived ? (
                <>
                  <p style={{ margin: 0, fontSize: '12.5px', lineHeight: 1.5, color: 'var(--accent-success-text, var(--text-secondary))' }}>
                    {t('gestures.calibrate.reviewOk')}
                  </p>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    <button type="button" data-gesture-button="calibrate-save" onClick={() => onSave(derived)} style={{ ...panelBtn, fontWeight: 700 }}>
                      {t('gestures.calibrate.save')}
                    </button>
                    <button type="button" data-gesture-button="calibrate-retry" onClick={restart} style={panelBtn}>{t('gestures.calibrate.retry')}</button>
                  </div>
                </>
              ) : (
                <>
                  <p style={{ margin: 0, fontSize: '12.5px', lineHeight: 1.5, color: 'var(--accent-red, #e5484d)' }}>
                    {t('gestures.calibrate.reviewBad')}
                  </p>
                  <button type="button" data-gesture-button="calibrate-retry" onClick={restart} style={panelBtn}>{t('gestures.calibrate.retry')}</button>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
