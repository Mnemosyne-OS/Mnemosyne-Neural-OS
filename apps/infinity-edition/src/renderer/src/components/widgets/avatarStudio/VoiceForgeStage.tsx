// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceForgeStage — the voice studio on the Avatar Studio's stage (doc 181 §10).
 *
 * Everything that moves is a fact of the forge, as on the picture overlay (§6):
 * - the ring is the waveform of the take in focus (its own samples, drawn in
 *   as it lands), and the part already heard brightens behind the playhead;
 * - inside it, the spectrum of the audio playing now (an AnalyserNode), and a
 *   glow as loud as the voice is; sparks leave the ring only while it sounds;
 * - while the talker works, the run's arcs fill one per take, and the clock in
 *   the middle is the real time spent;
 * - a kept voice sends one green wave out, once.
 * The loop runs while one of those is under way, and stops otherwise.
 *
 * @module widgets/avatarStudio/VoiceForgeStage
 */
import { useEffect, useMemo, useRef } from 'react';
import { currentLang, useI18n } from '../../../i18n/useI18n';
import type { OwnedBytes } from '../../../../../shared/lib/ownedBuffer';
import type { ForgeRun, ForgeTake, VoiceForge } from './useVoiceForge';

/** A take's waveform draws itself in over this long when it lands. */
const REVEAL_MS = 700;
/** The wave a kept voice sends out. */
const KEPT_WAVE_MS = 1400;
const MAX_SPARKS = 260;

interface Spark { x: number; y: number; vx: number; vy: number; life: number; green: boolean }

/** A CSS colour the canvas can take, read off the stage (custom properties resolve there). */
function cssColor(el: Element, name: string, fallback: string): string {
  const v = getComputedStyle(el).getPropertyValue(name).trim();
  return v || fallback;
}

const reducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The seconds a number reads as in this language, one decimal. */
function secs(n: number | null | undefined, lang: string): string {
  return n == null ? '—' : n.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** One take's card: its own waveform, how long it plays, its seed; chosen = green; « Use » keeps it and the avatar wears it. */
function TakeCard({ take, forge, lang }: { take: ForgeTake; forge: VoiceForge; lang: string }) {
  const { t } = useI18n();
  const ref = useRef<HTMLCanvasElement>(null);
  const chosen = forge.chosenId === take.id;
  const kept = forge.keptIds.includes(take.id);
  const playing = forge.playing === take.id;

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth || 160; const h = c.clientHeight || 34;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = cssColor(c, chosen || kept ? '--as-chosen' : '--as-hud', '#6fd6e8');
    const bars = 60; const step = take.peaks.length / bars; const bw = w / bars;
    for (let i = 0; i < bars; i++) {
      let m = 0;
      for (let j = Math.floor(i * step); j < Math.floor((i + 1) * step); j++) m = Math.max(m, take.peaks[j] ?? 0);
      const bh = Math.max(1.5, m * (h - 4));
      ctx.fillRect(i * bw + bw * 0.2, (h - bh) / 2, bw * 0.6, bh);
    }
  }, [take.peaks, chosen, kept]);

  return (
    <div
      role="radio" aria-checked={chosen} tabIndex={0}
      className={`as-forge-card${kept ? ' as-forge-kept' : ''}`}
      onClick={() => forge.choose(take.id)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); forge.choose(take.id); } }}
      aria-label={t('avatarStudio.forge.takeN', { n: take.n })}
    >
      <div className="as-forge-card-head">
        <span>{t('avatarStudio.forge.takeN', { n: take.n })}</span>
        {kept && <span className="as-forge-badge">✓ {t('avatarStudio.forge.keptBadge')}</span>}
      </div>
      <canvas ref={ref} className="as-forge-wave" aria-hidden />
      <div className="as-forge-card-foot">
        <button
          type="button" className="as-icon-btn"
          aria-label={t(playing ? 'avatarStudio.forge.stop' : 'avatarStudio.forge.play')} title={t(playing ? 'avatarStudio.forge.stop' : 'avatarStudio.forge.play')}
          onClick={(e) => { e.stopPropagation(); if (playing) forge.stop(); else forge.play(take.id); }}
        >
          {playing
            ? <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden><rect x="3" y="2" width="3.5" height="12" rx="1" fill="currentColor" /><rect x="9.5" y="2" width="3.5" height="12" rx="1" fill="currentColor" /></svg>
            : <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden><path d="M4 2.5v11l9-5.5z" fill="currentColor" /></svg>}
        </button>
        <span className="as-forge-facts">{t('avatarStudio.forge.seconds', { s: secs(take.seconds, lang) })} · #{take.seed}</span>
        {!kept && (
          <button
            type="button" className="as-forge-use" disabled={forge.keeping}
            onClick={(e) => { e.stopPropagation(); void forge.use(take.id); }}
          >
            ✓ {t('avatarStudio.forge.use')}
          </button>
        )}
      </div>
    </div>
  );
}

/** Where the ring stands this frame, and the two colours it is drawn in. */
interface ForgeRing { w: number; h: number; cx: number; cy: number; R: number; hud: string; green: string }

/** Fits the canvas to its box, clears it, and places the ring in the band the text and the cards leave free. */
function placeRing(
  canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, root: HTMLElement,
  readoutEl: HTMLElement | null, takesEl: HTMLElement | null, centerEl: HTMLElement | null,
): ForgeRing {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth; const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const hud = cssColor(root, '--as-hud', '#6fd6e8');
  const green = cssColor(root, '--as-chosen', '#3fa66a');
  // The ring lives in the band the text and the cards leave free: on a narrow
  // stage the title sits above it, and the cards always sit below it.
  const box = root.getBoundingClientRect();
  const readout = readoutEl?.getBoundingClientRect();
  const takesBox = takesEl?.getBoundingClientRect();
  const top = w < 700 && readout ? readout.bottom - box.top + 6 : 10;
  const bottom = takesBox ? takesBox.top - box.top - 6 : h - 10;
  const cx = w / 2; const cy = (top + bottom) / 2;
  // The outer orbit is 1.62 R: it has to fit the band and the width.
  const R = Math.max(26, Math.min(Math.min(w, h) * 0.2, (bottom - top) / 2 / 1.7, w / 2 / 1.7));
  if (centerEl) centerEl.style.top = `${cy}px`;
  return { w, h, cx, cy, R, hud, green };
}

/** The guides: the ring the waveform stands on, and the run's orbit. */
function drawGuides(ctx: CanvasRenderingContext2D, { cx, cy, R, hud }: ForgeRing): void {
  ctx.lineWidth = 1;
  ctx.strokeStyle = hud; ctx.globalAlpha = 0.22;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([2, 6]); ctx.globalAlpha = 0.16;
  ctx.beginPath(); ctx.arc(cx, cy, R * 1.62, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
}

/** The audio playing now: its spectrum inside the ring, its loudness as a glow. Returns the loudness. */
function drawSpectrum(ctx: CanvasRenderingContext2D, an: AnalyserNode, freq: OwnedBytes, wave: OwnedBytes, { cx, cy, R, hud, green }: ForgeRing): number {
  an.getByteFrequencyData(freq); an.getByteTimeDomainData(wave);
  let sum = 0;
  for (let i = 0; i < wave.length; i++) { const d = ((wave[i] ?? 128) - 128) / 128; sum += d * d; }
  const level = Math.min(1, Math.sqrt(sum / wave.length) * 3.2);
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.95);
  g.addColorStop(0, green); g.addColorStop(1, 'transparent');
  ctx.globalAlpha = 0.12 + level * 0.4; ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.95, 0, Math.PI * 2); ctx.fill();
  const bins = 64; const bars = bins * 2;
  ctx.strokeStyle = hud; ctx.lineWidth = Math.max(1.2, (Math.PI * 2 * R * 0.9) / bars * 0.45);
  for (let i = 0; i < bars; i++) {
    const k = i < bins ? i : bars - 1 - i;   // mirrored: low frequencies at the top, both sides
    const v = (freq[Math.floor(k * (freq.length * 0.7) / bins)] ?? 0) / 255;
    const a = -Math.PI / 2 + (i / bars) * Math.PI * 2;
    const r0 = R * 0.9; const r1 = r0 - v * R * 0.42;
    ctx.globalAlpha = 0.25 + v * 0.6;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke();
  }
  return level;
}

/** What the focus take's waveform reads besides the ring. */
interface FocusWave { now: number; still: boolean; level: number; landedAt: Map<string, number>; sparks: Spark[]; root: HTMLElement }

/** The waveform of the take in focus, drawn in as it lands; heard part brighter. Returns whether it still moves. */
function drawFocusWave(ctx: CanvasRenderingContext2D, ring: ForgeRing, take: ForgeTake, f: VoiceForge, o: FocusWave): boolean {
  const { cx, cy, R, hud, green } = ring;
  let animate = false;
  let at = o.landedAt.get(take.id);
  if (at === undefined) { at = o.now; o.landedAt.set(take.id, at); }
  const reveal = o.still ? 1 : Math.min(1, (o.now - at) / REVEAL_MS);
  if (reveal < 1) animate = true;
  const isGreen = take.id === f.chosenId || take.id === f.keptTakeId;
  const played = f.playing === take.id ? f.player.progress() : null;
  const n = take.peaks.length;
  ctx.strokeStyle = isGreen ? green : hud;
  ctx.lineWidth = Math.max(1.2, (Math.PI * 2 * R) / n * 0.5);
  for (let i = 0; i < n; i++) {
    if (i / n > reveal) break;
    const p = take.peaks[i] ?? 0;
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
    const r0 = R - p * R * 0.12; const r1 = R + 3 + p * R * 0.5;
    ctx.globalAlpha = played === null ? 0.85 : i / n <= played ? 1 : 0.32;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke();
  }
  if (played !== null) {
    const a = -Math.PI / 2 + played * Math.PI * 2;
    ctx.globalAlpha = 1; ctx.fillStyle = cssColor(o.root, '--as-forge-ink', '#fff'); ctx.shadowColor = isGreen ? green : hud; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(cx + Math.cos(a) * (R + 3), cy + Math.sin(a) * (R + 3), 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
  }
  shedSparks(ring, take, o, isGreen);
  return animate;
}

/** Sparks leave the ring where the voice is loud, only while it sounds. */
function shedSparks({ cx, cy, R }: ForgeRing, take: ForgeTake, { still, level, sparks }: FocusWave, isGreen: boolean): void {
  const n = take.peaks.length;
  if (!still && level > 0.04 && sparks.length < MAX_SPARKS) {
    const count = Math.round(level * 5);
    for (let s = 0; s < count; s++) {
      const i = Math.floor(Math.random() * n);
      const p = take.peaks[i] ?? 0;
      if (p < 0.25) continue;
      const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
      const r = R + 3 + p * R * 0.5;
      const speed = 0.6 + level * 2.2;
      sparks.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: 1, green: isGreen });
    }
  }
}

/** The run: one arc per take, filled as each one lands. Returns whether it is still under way (the clock ticks). */
function drawRunArcs(
  ctx: CanvasRenderingContext2D, { cx, cy, R, hud, green }: ForgeRing, run: ForgeRun,
  clockEl: HTMLElement | null, t: ReturnType<typeof useI18n>['t'], lang: string,
): boolean {
  let animate = false;
  const gap = 0.08; const seg = (Math.PI * 2) / run.total;
  ctx.lineWidth = 3; ctx.lineCap = 'round';
  for (let i = 0; i < run.total; i++) {
    const a0 = -Math.PI / 2 + i * seg + gap / 2; const a1 = a0 + seg - gap;
    const busy = run.endedAt === null && i === run.done;
    ctx.strokeStyle = i < run.done ? hud : busy ? green : hud;
    // The arc under way is lit green and steady: a pulse would be motion that measures nothing (§10.4).
    ctx.globalAlpha = i < run.done ? 0.9 : busy ? 0.7 : 0.14;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.62, a0, a1); ctx.stroke();
  }
  ctx.lineCap = 'butt';
  if (run.endedAt === null) {
    animate = true;
    if (clockEl) clockEl.textContent = t('avatarStudio.forge.seconds', { s: secs((Date.now() - run.startedAt) / 1000, lang) });
  }
  return animate;
}

/** A kept voice: one green wave out from the ring. Returns whether it is still going out. */
function drawKeptWave(ctx: CanvasRenderingContext2D, { cx, cy, R, green }: ForgeRing, keptAt: { current: number | null }, now: number, still: boolean): boolean {
  let animate = false;
  if (keptAt.current !== null) {
    const k = (now - keptAt.current) / KEPT_WAVE_MS;
    if (k < 1 && !still) {
      animate = true;
      ctx.strokeStyle = green; ctx.lineWidth = 2 + (1 - k) * 4; ctx.globalAlpha = 1 - k;
      ctx.beginPath(); ctx.arc(cx, cy, R * (1 + k * 1.1), 0, Math.PI * 2); ctx.stroke();
    } else keptAt.current = null;
  }
  return animate;
}

/** Sparks drift out and fade. */
function driftSparks(ctx: CanvasRenderingContext2D, sparks: Spark[], { hud, green }: ForgeRing): void {
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    if (!s) continue;
    s.x += s.vx; s.y += s.vy; s.life -= 0.022;
    if (s.life <= 0) { sparks.splice(i, 1); continue; }
    ctx.globalAlpha = s.life * 0.9; ctx.fillStyle = s.green ? green : hud;
    ctx.fillRect(s.x - 1, s.y - 1, 2, 2);
  }
}

/** The forge drawn over the stage: one canvas for the ring, the run and the sparks, the readout, the steps and the take cards. */
export function VoiceForgeStage({ forge }: { forge: VoiceForge }) {
  const { t } = useI18n();
  const lang = currentLang();
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const readoutRef = useRef<HTMLDivElement>(null);
  const takesRef = useRef<HTMLDivElement>(null);
  const centerRef = useRef<HTMLDivElement>(null);

  // The take the ring shows: the one playing, else the one kept, else the chosen one, else the newest.
  const focus = useMemo<ForgeTake | null>(function focusImpl() {
    const by = (id: string | null) => (id ? forge.takes.find((x) => x.id === id) ?? null : null);
    return by(forge.playing) ?? by(forge.keptTakeId) ?? by(forge.chosenId) ?? forge.takes[forge.takes.length - 1] ?? null;
  }, [forge.takes, forge.playing, forge.chosenId, forge.keptTakeId]);

  // What the loop reads each frame, refreshed on every render without restarting it.
  const live = useRef({ forge, focus, t });
  live.current = { forge, focus, t };
  const landedAt = useRef(new Map<string, number>());
  const keptAt = useRef<number | null>(null);
  const kick = useRef<() => void>(() => {});

  useEffect(() => {
    if (forge.kept) keptAt.current = performance.now();
  }, [forge.kept]);

  useEffect(function runForgeLoop() {
    const canvas = canvasRef.current;
    const root = rootRef.current;
    if (!canvas || !root) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const still = reducedMotion();
    const sparks: Spark[] = [];
    let raf = 0; let running = false;
    let freq: OwnedBytes | null = null; let wave: OwnedBytes | null = null;

    const frame = () => {
      const { forge: f, focus: take } = live.current;
      const now = performance.now();
      const ring = placeRing(canvas, ctx, root, readoutRef.current, takesRef.current, centerRef.current);
      let animate = false;

      // Guides: the ring the waveform stands on, and the run's orbit.
      drawGuides(ctx, ring);

      // The audio playing now: its spectrum inside the ring, its loudness as a glow.
      const an = f.player.analyser;
      let level = 0;
      if (an) {
        animate = true;
        if (!freq || freq.length !== an.frequencyBinCount) freq = new Uint8Array(an.frequencyBinCount);
        if (!wave || wave.length !== an.fftSize) wave = new Uint8Array(an.fftSize);
        level = drawSpectrum(ctx, an, freq, wave, ring);
      }

      // The waveform of the take in focus, drawn in as it lands; heard part brighter.
      if (take && drawFocusWave(ctx, ring, take, f, { now, still, level, landedAt: landedAt.current, sparks, root })) animate = true;

      // The run: one arc per take, filled as each one lands; the one under way breathes.
      const run = f.run;
      if (run && drawRunArcs(ctx, ring, run, clockRef.current, live.current.t, lang)) animate = true;

      // A kept voice: one green wave out from the ring.
      if (drawKeptWave(ctx, ring, keptAt, now, still)) animate = true;

      // Sparks drift out and fade.
      driftSparks(ctx, sparks, ring);
      if (sparks.length) animate = true;

      ctx.globalAlpha = 1;
      if (animate) raf = requestAnimationFrame(frame);
      else running = false;
    };

    kick.current = () => { if (!running) { running = true; raf = requestAnimationFrame(frame); } };
    kick.current();
    const ro = new ResizeObserver(() => kick.current());
    ro.observe(canvas);
    return () => { cancelAnimationFrame(raf); running = false; ro.disconnect(); kick.current = () => {}; };
  }, [lang]);

  // Every change of the forge is a reason to draw again.
  useEffect(() => { kick.current(); }, [forge.takes, forge.run, forge.playing, forge.chosenId, forge.keptTakeId, forge.kept, focus]);

  const run = forge.run;
  const busy = !!run && run.endedAt === null;
  const pending = busy ? run.total - run.done : 0;

  // The strip holds the session's history: the take that just landed, or the one coming, is the one shown.
  useEffect(() => {
    const el = takesRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [forge.takes.length, pending]);
  const instruct = run?.instruct ?? focus?.instruct ?? null;
  const stateLine = busy
    ? t('avatarStudio.forge.stateForging', { done: run.done + 1, total: run.total })
    : forge.playing ? t('avatarStudio.forge.statePlaying', { n: forge.takes.find((x) => x.id === forge.playing)?.n ?? 0 })
      : forge.kept ? t('avatarStudio.forge.stateKept', { name: forge.kept.label })
        : forge.takes.length ? t('avatarStudio.forge.stateChoose') : t('avatarStudio.forge.stateIdle');

  return (
    <div ref={rootRef} className={`as-forge${forge.playing ? ' as-talking' : ''}`} data-testid="voice-forge-stage">
      <canvas ref={canvasRef} className="as-forge-canvas" aria-hidden />
      <div ref={readoutRef} className="as-readout" aria-live="polite">
        <span className="as-big">{t('avatarStudio.forge.title')}</span>
        <span><span className="as-dot" />{stateLine}</span>
        {instruct && <span className="as-forge-instruct" title={t('avatarStudio.forge.instructTitle')}>{t('avatarStudio.forge.quoted', { text: instruct })}</span>}
      </div>
      {run && (
        <ol className="as-steps" aria-label={t('avatarStudio.forge.steps')}>
          {Array.from({ length: run.total }, (_, i) => {
            const n = run.firstN + i;
            const take = forge.takes.find((x) => x.n === n) ?? null;
            const state = i < run.done ? 'done' : busy && i === run.done ? 'now' : 'next';
            return (
              <li key={n} data-state={state}>
                <span className="as-step-mark">{state === 'done' ? '✓' : ''}</span>
                {t('avatarStudio.forge.takeN', { n })}
                {state === 'done' && take ? ` · ${t('avatarStudio.forge.seconds', { s: secs(take.ms / 1000, lang) })}${take.cold ? ` · ${t('avatarStudio.forge.loaded')}` : ''}` : ''}
              </li>
            );
          })}
        </ol>
      )}
      <div ref={centerRef} className="as-forge-center" aria-hidden={!busy}>
        {busy ? <span ref={clockRef} className="as-forge-clock">{t('avatarStudio.forge.seconds', { s: secs(0, lang) })}</span>
          : !forge.takes.length ? <span className="as-forge-hint">{t('avatarStudio.forge.hint')}</span> : null}
      </div>
      {(forge.takes.length > 0 || pending > 0) && (
        <div ref={takesRef} className="as-forge-takes" role="radiogroup" aria-label={t('avatarStudio.forge.takes')}>
          {forge.takes.map((take) => <TakeCard key={take.id} take={take} forge={forge} lang={lang} />)}
          {Array.from({ length: pending }, (_, i) => (
            <div key={`pending-${i}`} className="as-forge-card as-forge-pending" aria-hidden>
              <div className="as-forge-card-head"><span>{t('avatarStudio.forge.takeN', { n: (run?.firstN ?? 1) + (run?.done ?? 0) + i })}</span></div>
              <div className="as-forge-wave as-forge-wave-empty" />
              <div className="as-forge-card-foot"><span className="as-forge-facts">{i === 0 ? t('avatarStudio.forge.working') : '…'}</span></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
