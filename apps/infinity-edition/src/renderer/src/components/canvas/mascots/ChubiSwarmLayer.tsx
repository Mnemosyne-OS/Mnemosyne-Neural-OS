// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChubiSwarmLayer — the chubi that walk on the screen for the agent
 * conversations (doc 265 §6). It replaces the speech-bubble mascot and the
 * « N agents waiting » pill: no text, no button, the creatures are the news.
 *
 * - One conversation = one creature: a member of the person's band
 *   (`lookFor(key, taken, band)`, lib/chubiBand), kept while the band stays.
 * - A working agent: one small chubi strolling. A waiting agent: a chubi that
 *   heads for the middle and hops, and brings a friend every few minutes while
 *   nobody answers (`chubiSwarm`). A finished agent: a trampoline, then it goes.
 * - A click on any of them says « seen »: it opens nothing, lets go of the
 *   taskbar flash, and sends the whole band running off the screen.
 *
 * Screen-fixed, over the board's windows. Only the creatures take the mouse:
 * the layer itself lets every click through. One requestAnimationFrame loop
 * for all of them, alive only while a chubi is on screen.
 *
 * Primary window only, like the To-do alarms: two windows would send two bands.
 *
 * Default export only: SpatialCanvas loads it with lazyWithRetry.
 *
 * @module components/canvas/mascots/ChubiSwarmLayer
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../i18n/useI18n';
import { isPrimaryShellWindow } from '../../../lib/shellWindow';
import { isQuietNow, orbConversationOpen } from '../../../lib/notificationPrefs';
import {
  MASCOT_SOURCES,
  MASCOT_TEST_EVENT,
  readMascotRights,
  useMascotRights,
  type MascotSource,
  type MascotTestRequest,
} from '../../../lib/mascotRights';
import { useChubiBand } from '../../../lib/chubiBand';
import { getCockpitState, subscribeCockpit } from '../cockpit/cockpitStore';
import { releaseCardAttention } from '../cockpit/cardAttention';
import { conversationsOf, createChubiSwarm, plainStatus, type ChubiBand, type ChubiMood } from './chubiSwarm';
import { clampWalker, pickTarget, sendAway, spawnWalker, stepWalker, SIZE, type Bounds, type Walker } from './chubiMotion';
import { drawChubi, lookFor, type ChubiLook } from './chubiDraw';

/** Over the board's windows, under modal dialogs like the far-view intro (14500). */
const Z = 14200;
/** How often the swarm is read again without a Cockpit change (growth, end of a celebration). */
const RECHECK_MS = 5_000;
/** How long a « Try » band stays. */
const TEST_MS = 12_000;
/** Longest frame step: a tab back from the background must not teleport anyone. */
const MAX_DT = 0.05;

const TEST_MOOD: Record<MascotSource, ChubiMood> = { 'agent-waiting': 'waiting', 'agent-done': 'done', 'agent-working': 'working' };

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
}

function bounds(): Bounds {
  return { w: window.innerWidth, h: window.innerHeight };
}

function isQuiet(): boolean {
  return isQuietNow() || orbConversationOpen() || (typeof document !== 'undefined' && !!document.fullscreenElement);
}

function signature(bands: readonly ChubiBand[]): string {
  return bands.map((b) => `${b.key}|${b.mood}|${b.count}`).join('\n');
}

/** One rendered creature: what React needs to draw its box. */
interface Shown { id: string; key: string; size: number; label: string; tip: string }

export default function ChubiSwarmLayer(): JSX.Element | null {
  const { t } = useI18n();
  const rights = useMascotRights();
  const band = useChubiBand();
  const bandRef = useRef(band);
  bandRef.current = band;
  const primary = useMemo(() => isPrimaryShellWindow(), []);
  // Cards published before this moment were restored from the last run (chubiSwarm).
  const swarm = useRef<ReturnType<typeof createChubiSwarm> | null>(null);
  swarm.current ??= createChubiSwarm(Date.now());
  const [bands, setBands] = useState<ChubiBand[]>([]);
  const [tests, setTests] = useState<ChubiBand[]>([]);
  const [shown, setShown] = useState<Shown[]>([]);
  const walkers = useRef(new Map<string, Walker>());
  const nodes = useRef(new Map<string, HTMLButtonElement>());
  const canvases = useRef(new Map<string, HTMLCanvasElement>());
  const looks = useRef(new Map<string, ChubiLook>());
  const bandOf = useRef(new Map<string, ChubiBand>());
  const testTimers = useRef(new Set<ReturnType<typeof setTimeout>>());

  // A look is chosen once per conversation, away from the members and colours already on screen.
  const lookOf = (key: string): ChubiLook => {
    let l = looks.current.get(key);
    if (!l) {
      const taken = new Set<string>();
      for (const w of walkers.current.values()) {
        const other = w.key !== key ? looks.current.get(w.key) : undefined;
        if (other) { taken.add(other.id); taken.add(other.fur); }
      }
      l = lookFor(key, taken, bandRef.current);
      looks.current.set(key, l);
    }
    return l;
  };

  const recompute = useCallback(() => {
    if (!swarm.current) return;
    const next = swarm.current.step(conversationsOf(getCockpitState()), Date.now(), { rights: readMascotRights(), quiet: isQuiet() });
    setBands((prev) => (signature(prev) === signature(next) ? prev : next));
  }, []);

  // Cockpit changes, plus a slow clock for growth and the end of celebrations.
  useEffect(() => {
    if (!primary) return undefined;
    recompute();
    const off = subscribeCockpit(recompute);
    const id = setInterval(recompute, RECHECK_MS);
    return () => { off(); clearInterval(id); };
  }, [primary, recompute]);

  // A band changed in Settings: everyone on screen takes a look from the new one at their next frame.
  useEffect(() => { looks.current.clear(); }, [band]);

  // A level changed in Settings takes effect at once.
  useEffect(() => { if (primary) recompute(); }, [primary, rights, recompute]);

  // Settings' « Try » buttons: a short test band of that moment.
  useEffect(() => {
    if (!primary) return undefined;
    const timers = testTimers.current;
    const onTest = (e: Event) => {
      const { source } = (e as CustomEvent<MascotTestRequest>).detail ?? {};
      if (!source || !(MASCOT_SOURCES as readonly string[]).includes(source)) return;
      const key = `test:${source}`;
      const title = t('chubi.testTitle');
      const band: ChubiBand = {
        key, mood: TEST_MOOD[source], count: source === 'agent-waiting' ? 3 : 1,
        conversation: { key, sourceId: '', cardId: '', title, status: '', state: '', asking: false, publishedAt: 0, absorbed: false },
      };
      setTests((ts) => [...ts.filter((b) => b.key !== key), band]);
      const id = setTimeout(() => {
        timers.delete(id);
        setTests((ts) => ts.filter((b) => b.key !== key));
      }, TEST_MS);
      timers.add(id);
    };
    window.addEventListener(MASCOT_TEST_EVENT, onTest);
    return () => {
      window.removeEventListener(MASCOT_TEST_EVENT, onTest);
      for (const id of timers) clearTimeout(id);
      timers.clear();
    };
  }, [primary, t]);

  // Bands → walkers: newcomers walk in from an edge, the ones no band wants run off.
  useEffect(() => {
    if (!primary) return;
    const all = [...bands, ...tests];
    const b = bounds();
    const wanted = new Set<string>();
    bandOf.current = new Map(all.map((band) => [band.key, band]));
    for (const band of all) {
      for (let i = 0; i < band.count; i++) {
        const id = `${band.key}#${i}`;
        wanted.add(id);
        const w = walkers.current.get(id);
        if (!w) walkers.current.set(id, spawnWalker(id, band.key, band.mood, b, Math.random));
        else if (w.leaving) {
          // Called back while running off (a state change right after a click, « Try » twice): it turns round.
          w.leaving = false;
          w.mood = band.mood;
          w.size = SIZE[band.mood];
          pickTarget(w, b, Math.random);
        } else if (w.mood !== band.mood) { w.mood = band.mood; w.size = SIZE[band.mood]; clampWalker(w, b); }
      }
    }
    for (const w of walkers.current.values()) if (!wanted.has(w.id) && !w.leaving) sendAway(w, b);
    publishShown();
    // publishShown only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primary, bands, tests]);

  const publishShown = () => {
    const next: Shown[] = [];
    for (const w of walkers.current.values()) {
      const band = bandOf.current.get(w.key);
      const title = band?.conversation.title ?? '';
      const status = band ? plainStatus(band.conversation.status) : '';
      next.push({ id: w.id, key: w.key, size: w.size, label: t('chubi.aria', { title }), tip: status ? `${title}\n${status}` : title });
    }
    setShown(next);
  };

  // One animation loop for every chubi, alive while one is on screen.
  const anyone = shown.length > 0;
  useEffect(() => {
    if (!primary || !anyone) return undefined;
    const still = reducedMotion();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const paint = (w: Walker) => {
      const node = nodes.current.get(w.id);
      if (node) node.style.transform = `translate(${Math.round(w.x)}px, ${Math.round(w.y - w.hop * w.size * 0.35)}px)`;
      const ctx = canvases.current.get(w.id)?.getContext('2d');
      if (ctx) drawChubi(ctx, lookOf(w.key), { t: w.age, mood: w.mood, hop: w.hop, gaze: w.facing * 0.8 }, w.size, dpr);
    };
    if (still) {
      // Reduced motion: no walk, a row in the bottom-right corner; the ones sent away just go.
      const b = bounds();
      let right = b.w - 12;
      let gone = false;
      for (const w of [...walkers.current.values()]) {
        if (w.leaving) { walkers.current.delete(w.id); gone = true; continue; }
        right -= w.size + 6;
        w.x = right;
        w.y = b.h - w.size - 10;
        w.hop = 0;
        w.age = 1;
        paint(w);
      }
      if (gone) publishShown();
      return undefined;
    }
    let raf = 0;
    let last = performance.now();
    const crowd = new Map<string, number>();
    const tick = (now: number) => {
      const dt = Math.min(MAX_DT, (now - last) / 1000);
      last = now;
      const b = bounds();
      crowd.clear();
      for (const w of walkers.current.values()) crowd.set(w.key, (crowd.get(w.key) ?? 0) + 1);
      let gone = false;
      for (const w of [...walkers.current.values()]) {
        if (!stepWalker(w, dt, b, Math.random, crowd.get(w.key) ?? 1)) {
          walkers.current.delete(w.id);
          gone = true;
          continue;
        }
        paint(w);
      }
      if (gone) publishShown();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // The loop reads refs; it restarts when the crowd or the band changes (the still row repaints then).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primary, anyone, shown, band]);

  // A screen that shrank keeps everyone on it.
  useEffect(() => {
    if (!primary) return undefined;
    const onResize = () => { const b = bounds(); for (const w of walkers.current.values()) clampWalker(w, b); };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [primary]);

  const answer = (key: string) => {
    const band = bandOf.current.get(key);
    if (key.startsWith('test:')) {
      setTests((ts) => ts.filter((b) => b.key !== key));
      return;
    }
    swarm.current?.answer(key);
    // The press says « seen », nothing more: it opens no window (Tony, 2026-12-08:
    // opening the Chantier on a click served nothing; the person goes to the
    // conversation when they choose). The agent door's flash for this session lets go.
    if (band) releaseCardAttention(band.conversation.sourceId);
    recompute();
  };

  if (!primary || shown.length === 0) return null;

  return createPortal(
    <div data-testid="chubi-swarm" style={{ position: 'fixed', inset: 0, zIndex: Z, pointerEvents: 'none', overflow: 'hidden' }}>
      {shown.map((s) => (
        <button
          key={s.id}
          type="button"
          data-chubi={s.key}
          aria-label={s.label}
          title={s.tip}
          ref={(el) => { if (el) nodes.current.set(s.id, el); else nodes.current.delete(s.id); }}
          onClick={() => answer(s.key)}
          style={{
            position: 'absolute', left: 0, top: 0, width: s.size, height: s.size, padding: 0,
            border: 'none', background: 'transparent', cursor: 'pointer', pointerEvents: 'auto',
            transform: 'translate(-200px, -200px)', willChange: 'transform',
          }}
        >
          <canvas
            ref={(el) => {
              if (!el) { canvases.current.delete(s.id); return; }
              const dpr = Math.min(2, window.devicePixelRatio || 1);
              const px = Math.round(s.size * dpr);
              if (el.width !== px) { el.width = px; el.height = px; }
              canvases.current.set(s.id, el);
            }}
            style={{ width: s.size, height: s.size, display: 'block' }}
          />
        </button>
      ))}
    </div>,
    document.body,
  );
}
