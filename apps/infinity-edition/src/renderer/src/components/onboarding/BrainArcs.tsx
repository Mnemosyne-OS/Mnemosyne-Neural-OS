// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BrainArcs — electric arcs over the onboarding's brain (doc 192 §16): they
 * leave the brain's rim and reach for the pointer while it moves over the
 * stage, and on the last step they strike each face as it appears around it.
 * At rest, synapses fire inside the brain now and then: a short spark between
 * two of its points, so the brain reads as alive while the person reads.
 *
 * Drawn on a 2D canvas laid over the brain, the cometLayer way: cleared and
 * stopped when nothing flies, so an idle stage costs no frame. Laid above the
 * ring of faces, so a strike's head shows on the face it hits. The arc itself
 * is the orb's (auraKit.strokeJaggedArc). None under prefers-reduced-motion.
 *
 * @module components/onboarding/BrainArcs
 */
import { useEffect, useRef } from 'react';
import { CYAN, strokeJaggedArc } from '../shell/voice/aura/auraKit';

/** Arcs alive at once: the pool never grows. */
const MAX_ARCS = 12;
/** Seconds an arc takes to reach its target, then to fade. */
const GROW_S = 0.14;
const FADE_S = 0.3;
const KINKS = 7;
/** Arcs per second while the pointer moves. */
const FOLLOW_RATE = 9;
/** The pointer still this long, no new arc reaches for it. */
const FOLLOW_MS = 220;
/** The brain's centre and rim on the stage, as fractions of its box. */
const CENTRE_Y = 0.48;
const RIM = 0.24;
/** At rest, one synapse fires every MIN..MAX ms, its spark at most SPAN of the rim long. */
const SYNAPSE_MIN_MS = 180;
const SYNAPSE_MAX_MS = 650;
const SYNAPSE_SPAN = 0.45;

interface Arc { alive: boolean; x0: number; y0: number; tx: number; ty: number; follow: boolean; age: number; color: string }

export interface ArcStrikes {
  /** The elements to strike, in order, inside the stage. */
  selector: string;
  /** When the first strike lands after mount, then the gap between two. */
  baseMs: number;
  staggerMs: number;
}

interface Props {
  /** On the last step: one arc to each face as it appears. */
  strikes?: ArcStrikes;
}

export default function BrainArcs({ strikes }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Read at each arc: the accent is picked on the first screen, after the stage mounted.
    // The glow sprite reads a hex colour; a theme written otherwise keeps the orb's cyan.
    const accentNow = () => {
      const accent = getComputedStyle(host).getPropertyValue('--accent').trim();
      return /^#[0-9a-f]{6}$/i.test(accent) ? accent : CYAN;
    };
    const arcs: Arc[] = Array.from({ length: MAX_ARCS }, () => ({ alive: false, x0: 0, y0: 0, tx: 0, ty: 0, follow: false, age: 0, color: CYAN }));
    let pointer: { x: number; y: number } | null = null;
    let lastMove = 0, last = 0, acc = 0, raf = 0;

    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(host.clientWidth * dpr);
      canvas.height = Math.round(host.clientHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(host);

    /** An arc from a point of the rim facing (tx, ty), a little off its axis. */
    const spawn = (tx: number, ty: number, follow: boolean) => {
      const slot = arcs.find(a => !a.alive);
      if (!slot) return;
      const w = host.clientWidth, h = host.clientHeight;
      const cx = w / 2, cy = h * CENTRE_Y, R = Math.min(w, h) * RIM;
      const dist = Math.hypot(tx - cx, ty - cy);
      const angle = Math.atan2(ty - cy, tx - cx) + (Math.random() - 0.5) * 0.9;
      // A pointer inside the brain: the arc starts nearer the centre, never beyond its target.
      const r = Math.min(R, dist * 0.6);
      Object.assign(slot, { alive: true, x0: cx + Math.cos(angle) * r, y0: cy + Math.sin(angle) * r, tx, ty, follow, age: 0, color: accentNow() });
    };

    const frame = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now;
      const following = pointer !== null && now - lastMove < FOLLOW_MS;
      if (following && pointer) {
        acc = Math.min(3, acc + dt * FOLLOW_RATE);
        while (acc >= 1) { spawn(pointer.x + (Math.random() - 0.5) * 10, pointer.y + (Math.random() - 0.5) * 10, true); acc -= 1; }
      }
      ctx.clearRect(0, 0, host.clientWidth, host.clientHeight);
      ctx.lineCap = 'round';
      let alive = 0;
      for (const a of arcs) {
        if (!a.alive) continue;
        a.age += dt;
        if (a.age > GROW_S + FADE_S) { a.alive = false; continue; }
        alive++;
        // An arc reaching for the pointer keeps reaching for it while it grows.
        if (a.follow && pointer && a.age <= GROW_S) { a.tx = pointer.x; a.ty = pointer.y; }
        const grow = Math.min(1, a.age / GROW_S);
        const fade = a.age <= GROW_S ? 1 : Math.max(0, 1 - (a.age - GROW_S) / FADE_S);
        strokeJaggedArc(ctx, a.x0, a.y0, a.x0 + (a.tx - a.x0) * grow, a.y0 + (a.ty - a.y0) * grow, KINKS, Math.random, a.color, fade);
      }
      ctx.globalAlpha = 1;
      if (following || alive > 0) raf = requestAnimationFrame(frame);
      else { raf = 0; last = 0; }
    };
    const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };

    const onMove = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      lastMove = performance.now();
      wake();
    };
    const onLeave = () => { pointer = null; };
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerleave', onLeave);

    // The strikes: read where each face sits when its arc leaves, not at mount.
    const timers: ReturnType<typeof setTimeout>[] = [];

    // The synapses: a short spark between two points of the brain, at random
    // intervals. A timer chain, so the frame loop still stops between sparks.
    let synapseTimer: ReturnType<typeof setTimeout> | null = null;
    const fire = () => {
      const w = host.clientWidth, h = host.clientHeight;
      const cx = w / 2, cy = h * CENTRE_Y, R = Math.min(w, h) * RIM;
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R * 0.85;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.85;
      const b = Math.random() * Math.PI * 2, len = R * SYNAPSE_SPAN * (0.4 + Math.random() * 0.6);
      const slot = arcs.find(s => !s.alive);
      if (slot) Object.assign(slot, { alive: true, x0: x, y0: y, tx: x + Math.cos(b) * len, ty: y + Math.sin(b) * len, follow: false, age: 0, color: accentNow() });
      wake();
      synapseTimer = setTimeout(fire, SYNAPSE_MIN_MS + Math.random() * (SYNAPSE_MAX_MS - SYNAPSE_MIN_MS));
    };
    synapseTimer = setTimeout(fire, SYNAPSE_MAX_MS);
    if (strikes) {
      const targets = Array.from(host.querySelectorAll<HTMLElement>(strikes.selector));
      targets.forEach((el, i) => {
        timers.push(setTimeout(() => {
          const hr = host.getBoundingClientRect(), r = el.getBoundingClientRect();
          spawn(r.left + r.width / 2 - hr.left, r.top + r.height / 2 - hr.top, false);
          wake();
        }, strikes.baseMs + i * strikes.staggerMs));
      });
    }

    return () => {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      if (synapseTimer) clearTimeout(synapseTimer);
      ro.disconnect();
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
    };
  }, [strikes]);

  return <canvas ref={ref} aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 8 }} />;
}
