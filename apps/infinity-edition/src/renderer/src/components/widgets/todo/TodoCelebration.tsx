// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoCelebration — the reward for finishing something.
 *
 * One <canvas> over the viewport, a praise line, and one of six bursts drawn at
 * random. It listens on the cheer bus, so it does not care whether the task was
 * checked off in the widget, on a pinned card, or from the alert rail.
 *
 * 🚨 IT CANNOT SWALLOW A CLICK. `pointerEvents: none` on everything, always —
 * an animation that steals two seconds of input after every completed task
 * would be punishment dressed as a reward, and the person who just checked one
 * thing off is usually about to check off the next.
 *
 * ⚖️ Light mode and prefers-reduced-motion get the praise and no particles. The
 * congratulation is the point; the confetti is the decoration, and the machine
 * that asked for less work is the machine that needs the message to still land.
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { usePerfMode } from '../../../theme/usePerfMode';
import { readPendingCheer, subscribeCheer, type Cheer } from './todoCheer';
import { playCheerChime, playStageChime } from './todoChime';
import { readTodos } from './todoStore';
import { findCategory, catLabel } from './todoShared';
import {
  spawnCheer, stepParticle, particleAlpha, isDead, type Particle,
} from './todoCheerParticles';

/** Above the alert rail: a celebration is short and the rail is not going
 *  anywhere. */
const CHEER_Z = 9800;
/** How long the praise stays after the last particle dies. */
const BANNER_MS = 2600;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  } catch (err) {
    // No media query to ask: the full motion is the default, and it is said.
    console.info('[TodoCelebration] reduced-motion query unavailable:', err);
    return false;
  }
}

function drawStar(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? r : r * 0.45;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * radius;
    const y = Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

function paint(ctx: CanvasRenderingContext2D, particles: Particle[]): void {
  for (const p of particles) {
    const alpha = particleAlpha(p);
    if (alpha <= 0) continue;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y);
    if (p.shape === 'ring') {
      // The ring's "velocity" is a radius rate — it expands where the others
      // travel (see stepParticle, which leaves ring.y alone).
      const radius = p.size + p.vy * p.age * 60;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(0, radius), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      continue;
    }
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    if (p.shape === 'rect') {
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    } else if (p.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.shape === 'star') {
      drawStar(ctx, p.size);
    } else if (p.shape === 'glyph' && p.glyph) {
      ctx.font = `${p.size}px system-ui, "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.glyph, 0, 0);
    }
    ctx.restore();
  }
}

export default function TodoCelebration() {
  const { t } = useI18n();
  const { enabled: perfLite } = usePerfMode();
  const [cheer, setCheer] = useState<Cheer | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = useCallback(() => {
    if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
  }, []);

  useEffect(() => subscribeCheer(() => {
    const next = readPendingCheer();
    if (!next) return;
    setCheer(next);
    // A stage clear gets the fanfare and stays up twice as long: it is the
    // moment the person will want to have seen, not a passing tick.
    if (next.stage) playStageChime(); else playCheerChime();
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(
      () => { hideTimer.current = null; setCheer(null); },
      next.stage ? BANNER_MS * 2 : BANNER_MS,
    );
  }), []);

  useEffect(() => () => {
    stop();
    if (hideTimer.current) clearTimeout(hideTimer.current);
  }, [stop]);

  const quiet = perfLite || prefersReducedMotion();

  useEffect(function animateCheer() {
    if (!cheer || quiet) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const view = { w: window.innerWidth, h: window.innerHeight };
    canvas.width = Math.floor(view.w * dpr);
    canvas.height = Math.floor(view.h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const origin = cheer.at ?? { x: view.w / 2, y: view.h / 2 };
    // A stage clear is two bursts at once — the fireworks it always is, and
    // confetti from the same point — so it is unmistakably bigger than a tick.
    let particles = cheer.stage
      ? [...spawnCheer('fireworks', origin, view), ...spawnCheer('confetti', origin, view)]
      : spawnCheer(cheer.kind, origin, view);
    let last = performance.now();

    const frame = (t: number) => {
      // Clamped: a tab that was backgrounded hands back a delta of seconds, and
      // an unclamped step teleports every particle off screen in one frame.
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      ctx.clearRect(0, 0, view.w, view.h);
      for (const p of particles) stepParticle(p, dt);
      paint(ctx, particles);
      particles = particles.filter(p => !isDead(p));
      if (particles.length === 0) { rafRef.current = null; return; }
      rafRef.current = requestAnimationFrame(frame);
    };
    rafRef.current = requestAnimationFrame(frame);

    return () => {
      stop();
      ctx.clearRect(0, 0, view.w, view.h);
    };
  }, [cheer, quiet, stop]);

  if (!cheer) return null;

  // The stage banner: the list's own colour on the frame, its localised name
  // resolved NOW (a key travels, a name is drawn), the count of what it held.
  const stage = cheer.stage;
  const stageCat = stage ? findCategory(readTodos(), stage.listKey) : null;
  const stageLabel = stage ? (stageCat ? catLabel(stageCat, t) : stage.listKey) : '';
  const frameColor = stage ? stage.color : 'var(--accent)';

  return (
    <div
      aria-live="polite"
      style={{
        position: 'fixed', inset: 0, zIndex: CHEER_Z,
        pointerEvents: 'none',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      {!quiet && (
        <canvas
          ref={canvasRef}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        />
      )}
      <div
        className="todo-alert-in"
        data-testid={stage ? 'todo-stage-clear' : 'todo-cheer'}
        style={{
          position: 'relative',
          maxWidth: stage ? 'min(520px, calc(100vw - 48px))' : 'min(420px, calc(100vw - 48px))',
          textAlign: 'center',
          padding: stage ? '20px 30px' : '14px 22px',
          borderRadius: 16,
          background: 'var(--bg-panel)',
          border: `${stage ? 2 : 1}px solid ${frameColor}`,
          boxShadow: `0 16px 50px rgba(0, 0, 0, 0.45), 0 0 0 ${stage ? 8 : 5}px color-mix(in srgb, ${frameColor} ${stage ? 18 : 10}%, transparent)`,
        }}
      >
        {stage ? (
          <>
            {/* ── STAGE CLEAR ─────────────────────────────────────────────
                The arcade line the far view's rank already uses, now as the
                headline: the person has just seen a whole list go to zero. */}
            <div style={{
              fontSize: 11, fontFamily: 'var(--font-mono)', letterSpacing: '0.28em',
              textTransform: 'uppercase', fontWeight: 700, color: frameColor,
              textShadow: `0 0 12px color-mix(in srgb, ${frameColor} 70%, transparent)`,
            }}>
              ★ {t('todo.stageClear.title')} ★
            </div>
            <div data-testid="todo-stage-list" style={{
              marginTop: 8, fontSize: 22, fontWeight: 800, lineHeight: 1.2,
              color: 'var(--text-primary)', overflowWrap: 'anywhere',
            }}>
              {stageLabel}
            </div>
            <div style={{ marginTop: 6, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
              {t('todo.stageClear.body', { list: stageLabel, count: stage.count })}
            </div>
            <div style={{
              marginTop: 8, fontSize: 10, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {t(`todo.cheer.${cheer.line}`)} · {cheer.taskText}
            </div>
          </>
        ) : (
          <>
            <div style={{
              fontSize: 17, fontWeight: 700, color: 'var(--accent)', lineHeight: 1.25,
            }}>
              {t(`todo.cheer.${cheer.line}`)}
            </div>
            <div style={{
              marginTop: 5, fontSize: 11, color: 'var(--text-muted)',
              fontFamily: 'var(--font-mono)',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {cheer.taskText}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
