// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureShapeMeter — the measuring instrument of doc 106 §31.9, lot 0.
 *
 * Learned gestures will be recognised by distance between twelve-number hand
 * shapes (shapeVector.ts), and §31.5 needs two numbers nobody has: how far
 * apart three repetitions of the SAME pose fall, and how far apart two
 * DIFFERENT poses fall. This screen measures both on a real hand:
 *  - capture a pose held still for {@link CAPTURE_MS} (median of the frames);
 *  - name it;
 *  - read every distance: capture to capture, and capture to the live pose;
 *  - copy everything as JSON, to paste into a conversation or a doc.
 *
 * It decides nothing and stores nothing: closing it forgets the captures.
 *
 * 🎭 A capture that saw too few frames, or a hand that moved, is refused and
 * says why. A distance computed on a pose that was not held is not a
 * measurement of that pose.
 *
 * @module components/canvas/gesture/GestureShapeMeter
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { panelBtn } from '../../settings/panelStyles';
import { withDeadline } from '../../../../../shared/lib/withDeadline';
import { GESTURE_DEBUG_FRAME_EVENT, type GestureDebugFrame } from './gestureDebugStatus';
import { SHAPE_SPACE, SHAPE_LABELS, shapeDistance } from './shapeVector';
import {
  CAPTURE_MS, CAPTURE_COUNTDOWN_S as COUNTDOWN_S, shapedHand, judgeCapture, type CaptureFrame,
} from './poseCapture';
/** Rule 9: a clipboard that never answers. */
const COPY_MS = 15_000;

interface Capture {
  label: string;
  vec: number[];
  frames: number;
}

const fmt = (n: number | null) => (n === null ? '—' : n.toFixed(3));

const hint: React.CSSProperties = { fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 };
const cell: React.CSSProperties = { padding: '3px 6px', fontSize: '11px', fontVariantNumeric: 'tabular-nums', textAlign: 'right' };

/**
 * Live shape, captures, and the distance table. Mounted under the camera view
 * of the practice card, so it reads the same frames the engine publishes.
 */
export default function GestureShapeMeter() {
  const { t } = useI18n();
  const [live, setLive] = useState<number[] | null>(null);
  const [captures, setCaptures] = useState<Capture[]>([]);
  const [capturing, setCapturing] = useState(false);
  /** Seconds left before the capture starts, or null. */
  const [countdown, setCountdown] = useState<number | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [notice, setNotice] = useState<{ key: string; bad: boolean } | null>(null);
  const aliveRef = useRef(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const collectRef = useRef<((frame: GestureDebugFrame) => void) | null>(null);

  useEffect(() => {
    aliveRef.current = true;
    const onFrame = (e: Event) => {
      const frame = (e as CustomEvent<GestureDebugFrame>).detail;
      setLive(shapedHand(frame)?.shape ?? null);
      collectRef.current?.(frame);
    };
    window.addEventListener(GESTURE_DEBUG_FRAME_EVENT, onFrame);
    return () => {
      aliveRef.current = false;
      window.removeEventListener(GESTURE_DEBUG_FRAME_EVENT, onFrame);
      if (timerRef.current) clearTimeout(timerRef.current);
      if (tickRef.current) clearInterval(tickRef.current);
      collectRef.current = null;
    };
  }, []);

  /** The capture proper: 0.8 s of frames, after the countdown. */
  const runCapture = useCallback(() => {
    setNotice(null);
    const frames: CaptureFrame[] = [];
    collectRef.current = frame => {
      const h = shapedHand(frame);
      if (h?.shape) frames.push({ shape: h.shape, x: h.x, y: h.y });
    };
    timerRef.current = setTimeout(() => {
      collectRef.current = null;
      timerRef.current = null;
      if (!aliveRef.current) return;
      setCapturing(false);
      const verdict = judgeCapture(frames);
      if (!verdict.ok) { setNotice({ key: `gestures.meter.${verdict.reason}`, bad: true }); return; }
      const { vec } = verdict;
      setCaptures(prev => [...prev, { label: t('gestures.meter.poseN', { n: prev.length + 1 }), vec, frames: verdict.frames }]);
    }, CAPTURE_MS);
  }, [t]);

  /** Capture pressed (by hand or mouse): count down, then capture. */
  const capture = useCallback(() => {
    if (capturing) return;
    setCapturing(true);
    setNotice(null);
    let left = COUNTDOWN_S;
    setCountdown(left);
    tickRef.current = setInterval(() => {
      left -= 1;
      if (!aliveRef.current) return;
      if (left > 0) { setCountdown(left); return; }
      if (tickRef.current) clearInterval(tickRef.current);
      tickRef.current = null;
      setCountdown(null);
      runCapture();
    }, 1000);
  }, [capturing, runCapture]);

  const rename = (i: number, label: string) =>
    setCaptures(prev => prev.map((c, j) => (j === i ? { ...c, label } : c)));

  const copy = useCallback(async () => {
    const payload = {
      space: SHAPE_SPACE,
      labels: SHAPE_LABELS,
      captures: captures.map(c => ({ label: c.label, frames: c.frames, vec: c.vec.map(v => Number(v.toFixed(4))) })),
      distances: captures.map(a => captures.map(b => {
        const d = shapeDistance(a.vec, b.vec);
        return d === null ? null : Number(d.toFixed(4));
      })),
    };
    try {
      await withDeadline('shape meter copy', COPY_MS, navigator.clipboard.writeText(JSON.stringify(payload, null, 2)));
      if (aliveRef.current) setNotice({ key: 'gestures.meter.copied', bad: false });
    } catch (err) {
      console.error('[GESTURE METER] could not copy the measurements:', err);
      if (aliveRef.current) setNotice({ key: 'gestures.meter.copyFailed', bad: true });
    }
  }, [captures]);

  return (
    <div data-testid="gesture-shape-meter" style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <p style={{ margin: 0, fontSize: '11.5px', fontWeight: 600, color: 'var(--text-primary)' }}>{t('gestures.meter.title')}</p>
      <p style={hint}>{t('gestures.meter.hint')}</p>

      {/* The live shape, twelve numbers. */}
      <p data-testid="gesture-meter-live" style={{ ...hint, fontVariantNumeric: 'tabular-nums' }}>
        {t('gestures.meter.live')} {live ? live.map(v => v.toFixed(2)).join(' · ') : t('gestures.meter.noShape')}
      </p>

      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        <button type="button" data-testid="gesture-meter-capture" data-gesture-button="meter-capture" onClick={capture} disabled={capturing} style={{ ...panelBtn, opacity: capturing ? 0.6 : 1 }}>
          {countdown !== null ? t('gestures.meter.countdown', { n: countdown })
            : capturing ? t('gestures.meter.capturing') : t('gestures.meter.capture')}
        </button>
        {captures.length > 0 && (
          <>
            <button type="button" data-testid="gesture-meter-copy" data-gesture-button="meter-copy" onClick={() => void copy()} style={panelBtn}>{t('gestures.meter.copy')}</button>
            <button type="button" data-testid="gesture-meter-clear" data-gesture-button="meter-clear" onClick={() => { setCaptures([]); setNotice(null); }} style={panelBtn}>{t('gestures.meter.clear')}</button>
          </>
        )}
      </div>
      {notice && (
        <p data-testid="gesture-meter-notice" style={{ ...hint, color: notice.bad ? 'var(--accent-warning-text, var(--text-secondary))' : 'var(--accent-success-text, var(--text-secondary))' }}>
          {t(notice.key)}
        </p>
      )}

      {captures.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table data-testid="gesture-meter-table" style={{ borderCollapse: 'collapse', color: 'var(--text-secondary)' }}>
            <thead>
              <tr>
                <th style={{ ...cell, textAlign: 'left' }} />
                <th style={cell}>{t('gestures.meter.toLive')}</th>
                {captures.map((c, j) => <th key={j} style={cell}>{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {captures.map((a, i) => (
                <tr key={i}>
                  <td style={{ ...cell, textAlign: 'left' }}>
                    <input
                      aria-label={t('gestures.meter.rename')}
                      value={a.label}
                      onChange={e => rename(i, e.target.value)}
                      style={{ width: '110px', fontSize: '11px', background: 'transparent', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', borderRadius: 4, padding: '2px 4px' }}
                    />
                  </td>
                  <td style={{ ...cell, color: 'var(--text-primary)', fontWeight: 600 }}>{fmt(shapeDistance(a.vec, live))}</td>
                  {captures.map((b, j) => <td key={j} style={cell}>{i === j ? '·' : fmt(shapeDistance(a.vec, b.vec))}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
