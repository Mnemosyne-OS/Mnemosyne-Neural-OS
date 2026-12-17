// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GesturesStage — on the stage of « Les gestes », in the brain's place (Tony,
 * 30/10: « une petite démo avec les mains squelette »). Skeleton hands, drawn
 * as the gesture studio draws them (the same 21-joint wiring and pinch
 * colours, handSkeleton / handDraw), play the gestures on a little board:
 * 1. one hand pinches, grabs the board and moves it;
 * 2. two hands pinch and spread apart: the board zooms.
 * The step under the demo lights as it plays. A demo, not the camera: nothing
 * here reads a video. Still on one frame under prefers-reduced-motion.
 *
 * @module components/onboarding/GesturesStage
 */
import { useEffect, useState } from 'react';
import { Check, Hand } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { HAND_CONNECTIONS, PINCH_TIPS } from '../canvas/gesture/handSkeleton';
import { HAND_HUE } from '../canvas/gesture/handDraw';

/** One loop of the demo, in seconds. */
const LOOP_S = 8;

type Pt = readonly [number, number];
/** A right hand, palm to the camera, fingers up, in a 100-wide box (MediaPipe's 21 joints). */
const OPEN: readonly Pt[] = [
  [50, 95],
  [38, 85], [30, 75], [24, 66], [19, 58],
  [40, 60], [38, 45], [37, 35], [36, 26],
  [50, 58], [50, 42], [50, 31], [50, 21],
  [59, 60], [61, 45], [62, 35], [63, 27],
  [67, 65], [71, 54], [73, 46], [75, 39],
];
/** Where thumb and index meet when they pinch. */
const MEET: Pt = [31, 47];
/** The joints the pinch bends, and how far each one goes toward the meeting point. */
const BEND: Readonly<Record<number, number>> = { 3: 0.55, 4: 1, 6: 0.25, 7: 0.6, 8: 1 };

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** 0 → 1 between `from` and `to` seconds, eased. */
const ramp = (t: number, from: number, to: number) => {
  const k = clamp01((t - from) / (to - from));
  return k * k * (3 - 2 * k);
};

/** The hand's joints for a pinch amount, mirrored for a left hand. */
function handPoints(pinch: number, left: boolean): Pt[] {
  return OPEN.map((p, i) => {
    const k = (BEND[i] ?? 0) * pinch;
    const x = lerp(p[0], MEET[0], k);
    const y = lerp(p[1], MEET[1], k);
    return [left ? 100 - x : x, y] as const;
  });
}

interface DemoFrame {
  phase: 'grab' | 'zoom';
  boardX: number;
  boardScale: number;
  /** Pinch of the first hand, and of the second (null when it is not in view). */
  pinchA: number;
  pinchB: number | null;
}

/** The demo at second `t` of the loop. */
function demoAt(t: number): DemoFrame {
  if (t < 4) {
    const pinch = ramp(t, 0.6, 1.0) - ramp(t, 3.0, 3.4);
    const boardX = ramp(t, 1.1, 2.8) * 70 - ramp(t, 3.4, 3.95) * 70;
    return { phase: 'grab', boardX, boardScale: 1, pinchA: pinch, pinchB: null };
  }
  const pinch = ramp(t, 4.5, 4.9) - ramp(t, 7.0, 7.4);
  const boardScale = 1 + ramp(t, 5.0, 6.8) * 0.45 - ramp(t, 7.4, 7.95) * 0.45;
  return { phase: 'zoom', boardX: 0, boardScale, pinchA: pinch, pinchB: pinch };
}

/** The demo's clock: seconds into the loop, frozen for reduced motion. */
function useDemoClock(): number {
  const [t, setT] = useState(1.8);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setT(((now - start) / 1000) % LOOP_S);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return t;
}

const hue = (pinch: number) => (pinch > 0.8 ? HAND_HUE.closed : pinch > 0.2 ? HAND_HUE.between : HAND_HUE.open);

/** One skeleton hand, its meeting point placed at (gx, gy). */
function SkeletonHand({ pinch, left, gx, gy, size }: { pinch: number; left: boolean; gx: number; gy: number; size: number }) {
  const k = size / 100;
  const meetX = left ? 100 - MEET[0] : MEET[0];
  const pts = handPoints(pinch, left).map(([x, y]) => [gx + (x - meetX) * k, gy + (y - MEET[1]) * k] as const);
  const color = hue(pinch);
  return (
    <g style={{ filter: `drop-shadow(0 0 4px ${color})` }}>
      {HAND_CONNECTIONS.map(([a, b]) => {
        const pa = pts[a];
        const pb = pts[b];
        if (!pa || !pb) return null;
        return <line key={`${a}-${b}`} x1={pa[0]} y1={pa[1]} x2={pb[0]} y2={pb[1]} stroke={color} strokeWidth={2.2} strokeLinecap="round" opacity={0.9} />;
      })}
      {pts.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={i === PINCH_TIPS.thumb || i === PINCH_TIPS.index ? 3.4 : 2.2} fill={i === PINCH_TIPS.thumb || i === PINCH_TIPS.index ? color : 'var(--bg-void)'} stroke={color} strokeWidth={1.4} />
      ))}
    </g>
  );
}

const W = 420;
const H = 230;
const BOARD = { w: 150, h: 86 };

/** The board and the hands at the clock's second. */
function SkeletonDemo({ f }: { f: DemoFrame }) {
  const cx = W / 2 - 40 + f.boardX;
  const cy = H / 2;
  const bw = BOARD.w * f.boardScale;
  const bh = BOARD.h * f.boardScale;
  return (
    <svg data-testid="gestures-skeleton-demo" viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block', borderRadius: 12, background: 'var(--bg-void)', border: '1px solid var(--border-subtle)' }}>
      {/* The board: a window with its title bar. */}
      <g>
        <rect x={cx - bw / 2} y={cy - bh / 2} width={bw} height={bh} rx={8} fill="color-mix(in srgb, var(--accent) 10%, var(--bg-surface))" stroke="color-mix(in srgb, var(--accent) 55%, transparent)" />
        <line x1={cx - bw / 2} y1={cy - bh / 2 + 14} x2={cx + bw / 2} y2={cy - bh / 2 + 14} stroke="var(--border-subtle)" />
        {[0.8, 0.6, 0.7].map((w, i) => (
          <rect key={i} x={cx - bw / 2 + 12} y={cy - bh / 2 + 26 + i * 14 * f.boardScale} width={(bw - 24) * w} height={5} rx={2.5} fill="var(--text-muted)" opacity={0.45} />
        ))}
      </g>
      {f.pinchB === null ? (
        <SkeletonHand pinch={f.pinchA} left={false} gx={cx + bw / 2 - 18} gy={cy - bh / 2 + 7} size={110} />
      ) : (
        <>
          <SkeletonHand pinch={f.pinchA} left={false} gx={cx + bw / 2 - 6} gy={cy} size={100} />
          <SkeletonHand pinch={f.pinchB} left gx={cx - bw / 2 + 6} gy={cy} size={100} />
        </>
      )}
    </svg>
  );
}

const STEPS: { phase: DemoFrame['phase']; key: string }[] = [
  { phase: 'grab', key: 'gesturesCap1' },
  { phase: 'zoom', key: 'gesturesCap2' },
];

export default function GesturesStage({ enabled }: { enabled: boolean }) {
  const { t } = useI18n();
  const tk = (k: string) => t(`onboarding.visionStage.${k}` as Parameters<typeof t>[0]);
  const frame = demoAt(useDemoClock());
  const phase = frame.phase;

  return (
    <section data-testid="onboarding-gestures-stage" style={{ position: 'relative', zIndex: 5, flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', padding: '48px 44px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <header style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--accent)' }}>{tk('eyebrow')}</div>
        <h2 style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: '-0.01em', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 12 }}>
          <Hand size={26} style={{ color: 'var(--accent)' }} />{tk('gesturesName')}
        </h2>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5, maxWidth: 560 }}>{tk('gesturesTagline')}</p>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
          {[
            { text: tk('pillLocal'), color: 'var(--accent-success-text)' },
            { text: t('onboarding.gesturesStep.pillBundled'), color: 'var(--accent-info-text)' },
            { text: tk('pillCamera'), color: 'var(--accent-warning-text)' },
          ].map(p => (
            <span key={p.text} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600, padding: '4px 11px', borderRadius: 999, color: p.color, border: `1px solid color-mix(in srgb, ${p.color} 40%, transparent)`, background: `color-mix(in srgb, ${p.color} 10%, transparent)` }}>
              <span aria-hidden style={{ width: 6, height: 6, borderRadius: '50%', background: p.color }} />{p.text}
            </span>
          ))}
        </div>
      </header>

      <div style={{ padding: '18px 20px', borderRadius: 16, background: 'linear-gradient(160deg, color-mix(in srgb, var(--accent) 7%, var(--bg-surface)), var(--bg-surface))', border: '1px solid color-mix(in srgb, var(--accent) 22%, var(--border-subtle))', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <SkeletonDemo f={frame} />
        {/* The gesture playing, lit. */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {STEPS.map((s, i) => {
            const on = s.phase === phase;
            return (
              <div key={s.key} style={{ padding: '9px 12px', borderRadius: 10, fontSize: 12, lineHeight: 1.45, color: on ? 'var(--text-primary)' : 'var(--text-muted)', background: on ? 'color-mix(in srgb, var(--accent) 12%, var(--bg-void))' : 'var(--bg-void)', border: `1px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}`, transition: 'all 250ms ease-out' }}>
                <span style={{ fontFamily: 'var(--font-mono)', marginRight: 6, opacity: 0.7 }}>{i + 1}</span>{tk(s.key)}
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {(['gesturesCap3', 'gesturesCap4'] as const).map(k => (
          <div key={k} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 14px', borderRadius: 10, fontSize: 12.5, lineHeight: 1.5, color: 'var(--text-primary)', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            <Check size={14} style={{ color: 'var(--accent-success-text)', flexShrink: 0, marginTop: 3 }} />{tk(k)}
          </div>
        ))}
      </div>

      <p data-testid="gestures-stage-state" style={{ margin: 0, fontSize: 11.5, color: enabled ? 'var(--accent-success-text)' : 'var(--text-muted)' }}>
        {t(enabled ? 'onboarding.gesturesStep.stageOn' : 'onboarding.gesturesStep.stageOff')}
      </p>
    </section>
  );
}
