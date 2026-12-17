// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbAura — the light behind the voice orb, reacting to her voice.
 *
 * Field note 2026-10-14 (Tony): the canvas background layer drew his neural map
 * behind the orb, "the effect is nice", but it runs for the whole board all
 * session for a look that only matters around her. This puts the effect ON the
 * orb: it exists while the orb is open, nowhere else, and it moves with what
 * she says — loudness, spectrum and the attack of each syllable (aura/auraVoice).
 *
 * One canvas filling its positioned parent, never catching a click. The orb is
 * found by its `data-orb-anchor` attribute inside that same parent and measured
 * each frame, so the light follows the orb when the reply text pushes it up,
 * and a zoomed board (CSS-transformed plane) is undone by the ratio between the
 * canvas's layout size and its on-screen size.
 *
 * Cost, bounded on purpose:
 *  - backing store capped at MAX_BACKING_PX device pixels (a 4K full-screen
 *    canvas at DPR 2 would be ~130 MB of pixels);
 *  - one rAF loop, held while the board is being dragged, skipped while the
 *    canvas is off-screen, cancelled on unmount (rule 13);
 *  - painters keep fixed pools; nothing grows with the length of a reply.
 *
 * `still` paints one warmed-up frame (gallery thumbnails); `demo` speaks with a
 * simulated voice (the studio preview), so the effect can be judged without
 * anyone talking. prefers-reduced-motion paints one frame per state change.
 * `maxFps` caps the paint rate: the orb at rest on the board runs at 30, which
 * halves the cost of a light that moves slowly anyway.
 *
 * Default export only: OrbAuraLayer loads it with lazyWithRetry (the orb studio
 * imports it directly for its previews), and a .tsx that also exported values
 * would break Fast Refresh.
 */
import { useEffect, useRef } from 'react';
import { getTtsLevel, getTtsSpectrum } from '../../widgets/chat/ttsAudio';
import { GRAPH_LAYOUT_CHANGED_EVENT, type ShapeConfig } from '../../canvas/neuralShapeCloud';
import type { OrbAuraId } from './orbFaceConfig';
import { createAuraPainter } from './aura/auraSkins';
import { orbListenState } from '../floatingOrb/orbListenStore';
import { createVoiceState, demoVoice, stepVoice, SPECTRUM_BINS } from './aura/auraVoice';
import { createOrbPacer } from './orbPacing';
import { ease, type AuraPhase, type AuraScene } from './aura/auraKit';

/** Backing-store ceiling in device pixels (~9.6 MB of RGBA). */
const MAX_BACKING_PX = 2_400_000;
/** Visible sphere radius as a share of the anchor's smaller side (OrbSkin: r 52 in a 120 box). */
const SPHERE_SHARE = 0.43;
/** Frames simulated before a still thumbnail is painted, so it shows the effect in motion. */
const STILL_WARMUP_FRAMES = 48;

/** Phase → speed of the aura's own clock (thinking races, loading barely stirs). */
const SPEED: Record<AuraPhase, number> = { greeting: 1, listening: 1.2, thinking: 2.2, speaking: 1.5, idle: 0.7, loading: 0.45 };

export interface OrbAuraProps {
  skin: OrbAuraId;
  phase: AuraPhase;
  /** The orb's state colour (#rrggbb). */
  color: string;
  /** Speak with a simulated voice (settings preview). */
  demo?: boolean;
  /** One deterministic warmed-up frame, no loop (thumbnails). */
  still?: boolean;
  /** Orb radius in CSS px when no `[data-orb-anchor]` sits next to the canvas. */
  fallbackRadius?: number;
  /** Paint at most this many frames per second (absent = every frame). */
  maxFps?: number;
  /**
   * [DOC-31 §14.14] The side, in CSS px, of an orb that sits at the MIDDLE of
   * the positioned parent. The canvas is then a square centred there by layout,
   * the light is drawn at its middle (nothing is measured). Field 2026-10-16: on the
   * called orb the light was drawn beside her, at rest and while she talked.
   */
  around?: number;
  /**
   * [DOC-31 §14.14] Read the orb's continuous listen each frame: while it hears,
   * the light runs as « listening » (the arcs come INTO her), whatever `phase` says.
   */
  listenStore?: boolean;
}

/** The centred canvas's side, in orb sides: the sphere and its pulses reach about 4 orb radii. */
const AROUND_SPAN = 5;

/**
 * [DOC-31 §14.14] The figure the neural light turns, on EVERY orb: a sphere, never
 * the Neural Map's figure. Field 2026-10-16: Tony's map wears Rössler, a flat disc
 * with a long spike (its farthest node is 2.5 times the distance of 90 % of the
 * others, the only figure of 15 like that, measured on every family and seed);
 * around an orb the disc hides behind her and the spike draws one line to a far
 * dot, which is the « animation à côté » of that day. A sphere has no side to fall to.
 */
const ORB_SPHERE: ShapeConfig = { topology: 'spherical', primeFamily: 'standard', primeSeed: 1, disablePrimes: false };

export default function OrbAura({ skin, phase, color, demo = false, still = false, fallbackRadius, maxFps, around, listenStore = false }: OrbAuraProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef(phase); phaseRef.current = phase;
  const colorRef = useRef(color); colorRef.current = color;
  const reduced = typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const isStatic = still || reduced;
  // A static aura repaints when what it shows changes; a live one reads refs.
  const staticKey = isStatic ? `${phase}|${color}` : '';

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const painter = createAuraPainter(skin, { figure: ORB_SPHERE });
    if (!ctx || !painter) return;

    let raf = 0;
    let last = performance.now();
    let t = 0, demoT = 0;
    let w = 0, h = 0;
    let visible = true;
    let cx = NaN, cy = NaN, r = NaN;
    let anchor: HTMLElement | null = null;
    const voice = createVoiceState();
    const spec = new Uint8Array(SPECTRUM_BINS);
    const scene: AuraScene = {
      w: 0, h: 0, cx: 0, cy: 0, r: 0, t: 0, dt: 0, level: 0, onset: 0, onsetFired: false,
      bands: voice.bands, phase: phaseRef.current, color: colorRef.current,
    };

    const resize = () => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      let dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (w > 0 && h > 0 && w * h * dpr * dpr > MAX_BACKING_PX) dpr = Math.sqrt(MAX_BACKING_PX / (w * h));
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    /** Where the orb is, in canvas CSS px — eased so a layout jump glides. */
    const measure = (dt: number) => {
      let tx = w / 2, ty = h / 2, tr = fallbackRadius ?? Math.min(w, h) * 0.18;
      if (around !== undefined) {
        // Centred on the orb by layout: her centre is the canvas's, nothing to measure.
        tr = around * SPHERE_SHARE;
        if (!Number.isFinite(cx) || dt === 0) { cx = tx; cy = ty; r = tr; return; }
        const k = ease(14, dt);
        cx += (tx - cx) * k; cy += (ty - cy) * k; r += (tr - r) * k;
        return;
      }
      if (!anchor || !anchor.isConnected) anchor = canvas.parentElement?.querySelector<HTMLElement>('[data-orb-anchor]') ?? null;
      if (anchor) {
        const cr = canvas.getBoundingClientRect();
        const ar = anchor.getBoundingClientRect();
        if (cr.width > 0 && cr.height > 0 && ar.width > 0 && ar.height > 0) {
          const kx = w / cr.width, ky = h / cr.height;
          tx = (ar.left + ar.width / 2 - cr.left) * kx;
          ty = (ar.top + ar.height / 2 - cr.top) * ky;
          tr = Math.min(ar.width * kx, ar.height * ky) * SPHERE_SHARE;
        }
      }
      if (!Number.isFinite(cx) || dt === 0) { cx = tx; cy = ty; r = tr; return; }
      const k = ease(14, dt);
      cx += (tx - cx) * k; cy += (ty - cy) * k; r += (tr - r) * k;
    };

    const step = (dt: number, simulate: boolean) => {
      let ph: AuraPhase = phaseRef.current;
      if (listenStore && orbListenState().phase === 'listening') ph = 'listening';
      let raw = 0;
      let spectrum: Uint8Array | null = null;
      if (simulate) {
        demoT += dt;
        const d = demoVoice(demoT, spec);
        raw = d.level; spectrum = spec;
        ph = d.speaking ? 'speaking' : 'idle';
      } else if (ph === 'speaking') {
        raw = Math.min(1, getTtsLevel() * 1.6);
        spectrum = getTtsSpectrum(spec) ? spec : null;
      }
      t += dt * (SPEED[ph] ?? 1);
      stepVoice(voice, raw, spectrum, dt);
      measure(dt);
      if (!(r > 0) || w === 0 || h === 0) return;
      scene.w = w; scene.h = h; scene.cx = cx; scene.cy = cy; scene.r = r;
      scene.t = t; scene.dt = dt; scene.level = voice.level; scene.onset = voice.onset;
      scene.onsetFired = voice.onsetFired; scene.phase = ph; scene.color = colorRef.current;
      painter.paint(ctx, scene);
    };

    const paintStatic = () => {
      resize();
      if (still) {
        for (let i = 0; i < STILL_WARMUP_FRAMES; i++) step(1 / 60, true);
      } else {
        step(1 / 60, demo);
      }
    };

    const ro = new ResizeObserver(() => { if (isStatic) paintStatic(); else resize(); });
    ro.observe(canvas);
    const onReshape = () => { painter.reshape?.(); if (isStatic) paintStatic(); };
    window.addEventListener(GRAPH_LAYOUT_CHANGED_EVENT, onReshape);

    // Off-screen (the chat window panned away on the board): keep the loop, skip the work.
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(entries => { visible = entries.some(e => e.isIntersecting); });
      io.observe(canvas);
    }

    if (isStatic) {
      paintStatic();
    } else {
      resize();
      // A frame slightly early still counts (monitors do not tick exactly on the cap).
      const minGap = maxFps && maxFps > 0 ? (1000 / maxFps) * 0.9 : 0;
      // Gives the frame back to a drag or a struggling board (orbPacing).
      const pacer = createOrbPacer();
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        // Every rAF: it measures the board's real frame rate.
        pacer.observe(now);
        if (now - last < minGap) return;
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
        last = now;
        if (!visible || w === 0 || h === 0) return;
        if (!pacer.allow(now)) return;
        step(dt, demo);
      };
      raf = requestAnimationFrame(frame);
    }

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io?.disconnect();
      window.removeEventListener(GRAPH_LAYOUT_CHANGED_EVENT, onReshape);
    };
  }, [skin, isStatic, still, demo, staticKey, fallbackRadius, maxFps, around, listenStore]);

  if (skin === 'none') return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-testid="orb-aura"
      style={{
        ...(around !== undefined
          // A square centred on the middle of the parent, where the orb sits.
          ? { position: 'absolute', left: '50%', top: '50%', width: around * AROUND_SPAN, height: around * AROUND_SPAN, marginLeft: -(around * AROUND_SPAN) / 2, marginTop: -(around * AROUND_SPAN) / 2 }
          : { position: 'absolute', inset: 0, width: '100%', height: '100%' }),
        pointerEvents: 'none', display: 'block',
        animation: still ? undefined : 'mnemoTipFade 420ms ease',
      }}
    />
  );
}
