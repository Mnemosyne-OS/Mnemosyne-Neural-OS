// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type Dispatch, type MutableRefObject, type ReactNode, type SetStateAction } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useI18n } from '../../i18n/useI18n';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { useWorkPrefs } from './workCardPrefsStore';
import { cutAllMics, openMics, subscribeMics, type OpenMic } from '../widgets/chat/micDevice';
import { formatClock } from '../../lib/formatClock';
import { onDevWork } from '../../lib/devWorkSimulator';
import { islandRoom, isOrbMic, subscribeVoiceStatus, voiceIslandLine, voiceStatus, type IslandLine } from '../../lib/voiceTurnStatus';
// The orb's voice gets sound waves and an open microphone gets a mic, so the
// two read apart when they sit side by side.
import { AudioLines, Mic } from 'lucide-react';
import { isTitleBarCompact, useTitleBarMode } from './titleBarMode';
import { pauseBuild, readRunningBuild, type RunningBuild } from './buildCloseGuard';
import PaletteChip from './PaletteChip';

/**
 * The docked work readout. Lazy, and mounted only once the human has actually
 * docked it: it is a surface behind a choice, so it has no business in the
 * first paint of a window whose owner never made that choice.
 */
const WorkHeaderReadout = lazyWithRetry(() => import('./WorkHeaderReadout'), { name: 'WorkHeaderReadout' });
// The vectorisation pause (main/models/embedHold): loaded only once there is
// something to pause or to end, so the boot graph does not carry it.
const EmbedHoldControl = lazyWithRetry(() => import('./EmbedHoldControl'), { name: 'EmbedHoldControl' });
// The Guard's state (doc 152 §3.2): nothing while disarmed, so out of the boot graph.
const GuardBadge = lazyWithRetry(() => import('./GuardBadge'), { name: 'GuardBadge' });
const RemoteAgentsBadge = lazyWithRetry(() => import('./RemoteAgentsBadge'), { name: 'RemoteAgentsBadge' });
const EgressPortBadge = lazyWithRetry(() => import('./EgressPortBadge'), { name: 'EgressPortBadge' });
const InternetCutSwitch = lazyWithRetry(() => import('./InternetCutSwitch'), { name: 'InternetCutSwitch' });

/** The vectorisation pause as main pushes it (models/embedPause). */
type EmbedPauseView = {
  busy: boolean;
  paused: boolean;
  hold?: { kind: 'timed'; until: number } | { kind: 'restart' } | null;
  carried?: boolean;
};

/**
 * Last resort on the silent close-time pass: the window leaves even if the pass
 * never comes back.
 *
 * Generous on purpose. The facts leg alone was measured at roughly 95 s on a
 * board holding 57 live conversations, and cutting a pass that is working costs
 * the person the memory they asked to keep. The real answer to a long wait is
 * the button on the closing screen; this covers the case where nobody is there
 * to press it.
 */
const AUTO_CONSOLIDATION_CEILING_MS = 5 * 60_000;

/**
 * Steps kept on the closing screen. Enough to see the count move, few enough
 * that the screen stays what it is: a window on its way out, not a console.
 */
const CLOSING_LINES_SHOWN = 4;
/** Left inset on macOS: the traffic lights (x 12, ≈ 52 px wide) plus a 14 px gap. */
const MAC_TRAFFIC_LIGHTS_INSET = 78;

/** Resolves with `work`, or rejects once `ms` have passed. Clears its timer either way. */
function raceDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`close-time consolidation exceeded ${ms}ms`)), ms);
    }),
  ]).finally(() => { if (timer !== undefined) clearTimeout(timer); });
}

/**
 * TitleBar — Protocol P1: graceful shutdown with confirmation dialog
 * Activity bus: listens to download + embed + dream + sync + infer events
 *
 * @param workReadout Whether this window may dock the work readout here. Only
 *   the shell has one to dock — a cartridge window has no card stack either,
 *   and a standalone cartridge announcing the host's ingest wave would be the
 *   host speaking through a window that is not its own.
 */
export default function TitleBar({ workReadout = false, palette = false }: {
  workReadout?: boolean;
  /** Show the command palette chip. Only the board mounts the palette; a cartridge window would show a dead button. */
  palette?: boolean;
} = {}) {
  const { t } = useI18n();
  const { anchored } = useWorkPrefs();
  const [embedPause, setEmbedPause] = useState<EmbedPauseView | null>(null);
  // [INGEST-HOLD] The folder line is running: the pause chip shows then too,
  // since the pause now holds the line (a words-only vault never embeds, so
  // `embedPause.busy` alone never lit the chip during its catch-up).
  const [queueBusy, setQueueBusy] = useState(false);
  // The dev simulator's pretend backlog (Settings › Developer): the chip shows
  // then too, so the pause can be tried without a real catch-up.
  const [simBusy, setSimBusy] = useState(false);
  useEffect(() => onDevWork((simTasks) => setSimBusy(simTasks.length > 0)), []);
  const [activity, setActivity] = useState<{
    icon: string;
    label: string;
    sub?: string;
    progress?: number;
    color: string;
    glow: string;
    /** Put up by the folder line (so a pause can say the line waits). */
    fromQueue?: boolean;
  } | null>(null);
  const [p1Open, setP1Open] = useState(false);
  const [p1Closing, setP1Closing] = useState(false);
  /**
   * The closing screen's two honest facts, and they only exist on the AUTO path.
   *
   * With "always consolidate" remembered there is no modal, so the whole pass
   * ran behind a blinking logo that said "Saving…" and nothing else — no phase,
   * no clock, no way out. A pass that legitimately takes minutes and a pass that
   * is stuck look exactly the same there, which is why it got reported as the
   * app refusing to close. `closingWork` being non-null is what says a pass is
   * actually in flight, so the button is never offered on the plain path where
   * there is nothing to stop.
   */
  const [closingWork, setClosingWork] = useState<{ phase: 'facts' | 'dream' | 'done'; stage?: 'model_load' } | null>(null);
  const [closingStopping, setClosingStopping] = useState(false);
  /**
   * The engine's own account, last lines first-in-last-out, and the clock.
   *
   * Both, not either. The lines are what shows the dream actually working, but
   * they are not enough on their own: measured in the field log of 2026-09-20,
   * octave-vec sits on a single big vault for 21 to 31 seconds without emitting
   * one. Frozen lines under a blinking logo are exactly what a hang looks like,
   * so the clock is what carries those gaps (doc 86 §v8: a capped percent looks
   * stuck, a clock never does).
   */
  const [closingLines, setClosingLines] = useState<string[]>([]);
  const [closingStartedAt, setClosingStartedAt] = useState<number | null>(null);
  const [closingElapsed, setClosingElapsed] = useState(0);
  /**
   * The way back out of AUTO, and it exists because there was none.
   *
   * `quit.setConfig` has exactly one caller, the checkbox inside the modal, and
   * the modal stops appearing the moment `auto` is true. So ticking "always
   * consolidate" was a one-way door: no settings page, no second caller, nothing
   * to undo it. This screen is the only place that surface still reaches, so the
   * checkbox belongs here too.
   */
  const [closingAlways, setClosingAlways] = useState(true);
  const [closingOptions, setClosingOptions] = useState<{ facts: boolean; dream: boolean } | null>(null);

  // A 3D build the close would stop (buildCloseGuard), read at the click and said in the modal.
  const [build, setBuild] = useState<RunningBuild | null>(null);
  const [pausing, setPausing] = useState<'idle' | 'pausing' | 'failed'>('idle');
  const checkingClose = useRef(false);

  // Protocol P1: graceful close
  const handleClose = async () => {
    if (checkingClose.current) return;
    checkingClose.current = true;
    let running: RunningBuild | null = null;
    try {
      running = await readRunningBuild();
    } finally {
      checkingClose.current = false;
    }
    setBuild(running);
    setPausing('idle');
    if (activity || running) {
      // Activity in progress → ask for confirmation
      setP1Open(true);
    } else {
      void doClose();
    }
  };

  // « Pause and close »: the build is kept at its step, Lab 3D resumes it later, then the app closes.
  // Anything but a confirmed pause keeps the app open: closing would lose the run.
  const pauseThenClose = async () => {
    if (!build || pausing === 'pausing') return;
    setPausing('pausing');
    const outcome = await pauseBuild(build.id);
    if (outcome !== 'paused') {
      setPausing('failed');
      return;
    }
    setPausing('idle');
    setP1Open(false);
    void doClose();
  };

  const doClose = async () => {
    // [QUIT-CONSOLIDATION] Offer to consolidate memory before closing — done HERE,
    // in the close flow, rather than via a main-side window interception (which
    // collided with this very P1 flow and deadlocked the close).
    let state: {
      pending: number;
      config: QuitConsolidationConfig;
      estimate?: { conversations: number; factsSeconds: number | null; dreamSeconds: number | null };
      localReady?: boolean;
    } | null = null;
    try {
      const s = await window.mnemo.quit.getState();
      // The measured estimate rides along so the modal can show a duration
      // without a second round-trip while the human is already waiting.
      // `localReady` rides along because the modal's "always" checkbox is where
      // the human opts into the local-only silent pass, and it cannot describe
      // what that costs without knowing whether a local model exists at all.
      if (s.success) state = { pending: s.pending, config: s.config, estimate: s.estimate, localReady: s.localReady };
    } catch { /* consolidation unavailable → just close */ }

    const cfg = state?.config;
    if (state && state.pending > 0 && cfg?.promptEnabled && !cfg.auto) {
      // Hand off to the consolidation modal — it runs (if the human agrees) and
      // then closes the window itself.
      window.dispatchEvent(new CustomEvent('mnemo:quit-consolidate', { detail: state }));
      return;
    }

    setP1Closing(true);
    if (state && state.pending > 0 && cfg?.auto) {
      // Remembered "always consolidate" → run silently (local-only), then close.
      // Silent means no modal, not unaccountable: the closing screen says which
      // leg is running and offers the same way out the modal has.
      const options = cfg.options;
      let offProgress: (() => void) | null = null;
      // Nothing ticked means nothing runs, so the screen stays plain and offers
      // no button: there would be nothing behind it to stop.
      if (options.facts || options.dream) {
        // The opening phase is DERIVED from what was ticked, never assumed —
        // a dream-only pass must not read "consolidating facts" until the first
        // progress event happens to arrive.
        setClosingWork({ phase: options.facts ? 'facts' : 'dream' });
        setClosingStartedAt(Date.now());
        setClosingAlways(true);
        setClosingOptions(options);
        offProgress = window.mnemo.quit.onProgress(p => {
          setClosingWork({ phase: p.phase, stage: p.stage });
          // Only the tail is kept: this screen shows the last few steps, and a
          // window that is on its way out has no business growing a DOM node
          // per line of a dream that emits hundreds.
          const fresh = p.lines ?? [];
          if (fresh.length > 0) setClosingLines(prev => [...prev, ...fresh].slice(-CLOSING_LINES_SHOWN));
        });
      }
      try {
        await raceDeadline(window.mnemo.quit.runConsolidation(options, true), AUTO_CONSOLIDATION_CEILING_MS);
      } catch (err) {
        // Rule 7. A closing window has no surface left to report to, but a pass
        // that was walked away from must leave a trace: it is the only record
        // that this close did less than it was asked to.
        console.warn('[QUIT] silent consolidation did not finish, closing anyway:', err);
      } finally {
        offProgress?.();
      }
      window.mnemo.window.close();
      return;
    }
    // Nothing pending (or the prompt is off) → the existing graceful close.
    setTimeout(() => window.mnemo.window.close(), 800);
  };

  /**
   * The chrono. Runs only while a pass is actually in flight, and is cleared on
   * every exit (rules 10 and 13) — including the pass ending, which is the one
   * that would otherwise leave a 1 Hz timer behind on a window that is closing.
   */
  useEffect(() => tickClosingClock(closingStartedAt, setClosingElapsed), [closingStartedAt]);

  /**
   * Leaving AUTO from the closing screen. Only ever written on an untick: this
   * pass is already running, so there is nothing to opt back INTO here, and a
   * control that could re-arm what is already armed would say nothing.
   *
   * The options are kept exactly as they were. The human is turning off "stop
   * asking me", not choosing different work.
   */
  const stopAlwaysConsolidating = () => {
    setClosingAlways(false);
    void window.mnemo.quit.setConfig({
      promptEnabled: true,
      auto: false,
      options: closingOptions ?? { facts: true, dream: false },
    });
  };

  /**
   * "Close now" on the silent path. The stop is cooperative, so the step in
   * flight still lands; `runConsolidation` then returns and doClose closes the
   * window on its own. The button reports that it was pressed rather than
   * pretending the wait is over, because the wait is not over yet.
   */
  const stopClosingWork = () => {
    setClosingStopping(true);
    void window.mnemo.quit.abort(true);
  };


  useEffect(() => listenActivity(t, setActivity), [t]);

  // ── The vectorisation pause: whether there is something to pause or to end ──
  useEffect(() => followEmbedPause(setEmbedPause), []);

  // ── 3. DocWatch vectorization → the header's existing "embed" activity slot ──
  // Vectorization events flow on docwatch:event (not the activity bus), so the
  // header never lit up while DocWatch was embedding — the work was invisible.
  // Feed them into the same indicator (⬡ Vectorisation), auto-clearing after idle.
  // [QUEUE] While the sequential per-folder ingest line is running, IT owns the
  // slot: real x/y progress on the active folder plus how many folders wait —
  // the header answer to "is the app frozen?" during a bulk catch-up.
  useEffect(() => followIngestLine(t, setActivity, setQueueBusy),
    // t is stable; mirrors the deps of the activity effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  []);

  /**
   * 🪤 `useSyncExternalStore`, not an effect + state: the registry is written
   * from outside React (a track ending), and its snapshot is the SAME array
   * until something changes — a fresh one every read loops forever.
   */
  const mics = useSyncExternalStore(subscribeMics, openMics, openMics);
  /**
   * The one microphone to name, when there is exactly one. Derived rather than
   * asserted: `mics.length === 1` tells TypeScript nothing about `mics[0]`, and
   * a `!` there would promise a label for an array a future refactor could hand
   * us empty. `undefined` falls through to the counted phrase, which is true for
   * one mic as well as for four.
   */
  /**
   * What the orb's voice turn is doing (lib/voiceTurnStatus). While it says
   * something, it speaks for the orb's own microphones: « À l'écoute » then
   * comes from the listener being live, never from a door's label — the label
   * alone read « À l'écoute · barge-in » through a 45 s voice load.
   */
  const voice = useSyncExternalStore(subscribeVoiceStatus, voiceStatus, voiceStatus);
  const orbMicOpen = mics.some(m => isOrbMic(m.label));
  // 🚨 Every OTHER door keeps its own pill: a fact about a microphone is never
  // folded into a sentence about something else.
  const shownMics = voice ? mics.filter(m => !isOrbMic(m.label)) : mics;
  const soleMic = shownMics.length === 1 ? shownMics[0] : undefined;
  const [voiceNow, setVoiceNow] = useState(() => Date.now());
  const island = voice ? voiceIslandLine(voice, voiceNow, t, orbMicOpen) : null;
  const islandTicking = !!island?.ticking;
  // The clock only runs while the line shows one (rule 13: no timer for nothing).
  useEffect(() => {
    if (!islandTicking) return;
    setVoiceNow(Date.now());
    const id = window.setInterval(() => setVoiceNow(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, [islandTicking, voice]);
  /**
   * 🪤 The activity indicator (« Indexation »…) is centred ABSOLUTELY, so a long
   * pill in the flow ran under it (field, Tony, 2026-10-15). The pill stops
   * short of the indicator's MEASURED left edge and ellipsises; the full line
   * is in its tooltip. Unmeasured (no layout yet) = no limit, never zero.
   */
  const islandRef = useRef<HTMLElement | null>(null);
  const activityRef = useRef<HTMLDivElement | null>(null);
  const [islandMax, setIslandMax] = useState<number | null>(null);
  const hasIsland = !!island;
  const hasActivity = !!activity;
  // The pill is a <button> while it cuts a mic and a <span> otherwise: a new element.
  const islandLever = !!island?.recording;
  useLayoutEffect(() => measureIsland(islandRef, activityRef, setIslandMax), [hasIsland, hasActivity, islandLever]);
  const isMacPlatform = window.mnemo?.window?.platform === 'darwin';

  /**
   * Words or icons (titleBarMode). `auto` reads the bar's OWN width, measured
   * here; unmeasured stays null and reads as wide, so a DOM without layout
   * keeps the sentences.
   */
  const titleBarMode = useTitleBarMode();
  const barRef = useRef<HTMLDivElement | null>(null);
  // A boolean, not the width: React skips the update while it does not flip,
  // so a window being dragged wider does not re-render the bar every frame.
  const [barNarrow, setBarNarrow] = useState(false);
  useLayoutEffect(() => watchBarWidth(barRef, setBarNarrow), []);
  const compact = titleBarMode === 'auto' ? barNarrow : isTitleBarCompact(titleBarMode, null);
  const micSentence = soleMic
    ? t('titlebar.micOne', { what: soleMic.label })
    : t('titlebar.micMany', { n: String(shownMics.length) });

  /** The activity indicator: centred over the bar (words), or in the right-hand flow (icons). */
  const renderActivity = (inFlow: boolean) => (
    <AnimatePresence>
      {activity && (
        <motion.div
          key="activity-indicator"
          ref={activityRef}
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.2 }}
          style={{
            ...(inFlow
              ? { position: 'relative' as const, flexShrink: 0 }
              : { position: 'absolute' as const, left: '50%', transform: 'translateX(-50%)' }),
            display: 'flex', alignItems: 'center', gap: '8px',
            zIndex: 1, WebkitAppRegion: 'no-drag' as never,
          }}
          data-testid="titlebar-activity"
          data-in-flow={inFlow ? 'true' : 'false'}
          title={compact
            ? [activity.label, activity.sub, activity.fromQueue && embedPause?.hold ? t('titlebar.activity.queuePaused') : null]
              .filter(Boolean).join(' · ')
            : undefined}
        >
          <PulsingOrb color={activity.glow} />

          {/* Activity type icon */}
          <span style={{ fontSize: '13px', color: activity.color, opacity: 0.8 }}>
            {activity.icon}
          </span>

          {/* Icons mode: the orb and the glyph say what runs, the tooltip says the rest. */}
          {!compact && (
            <span style={{ fontSize: '11px', color: activity.color, letterSpacing: '0.03em' }}>
              {activity.label}
            </span>
          )}

          {!compact && activity.sub && (
            <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
              · {activity.sub}
            </span>
          )}

          {activity.fromQueue && !!embedPause?.hold && (
            <span data-testid="queue-paused" style={{ fontSize: '10px', color: 'var(--accent-warning)' }}>
              {compact ? '⏸' : `· ${t('titlebar.activity.queuePaused')}`}
            </span>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div
      ref={barRef}
      data-compact={compact ? 'true' : 'false'}
      className="titlebar-drag-region"
      style={{
        height: '36px',
        minHeight: '36px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        // macOS draws its native traffic lights at the LEFT of this bar
        // (`trafficLightPosition` x 12 in appWindows.ts, three 12 px dots ≈ 52 px):
        // without this inset the app's name was painted underneath them.
        padding: isMacPlatform ? `0 12px 0 ${MAC_TRAFFIC_LIGHTS_INSET}px` : '0 12px',
        background: 'transparent',
        borderBottom: '1px solid var(--border-subtle)',
        flexShrink: 0,
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Global progress bar (background layer) */}
      <ProgressBar activity={activity} />

      {/* The left-hand group. One container on purpose, like the right-hand one:
          as separate children of a `space-between` bar, the Guard and the remote
          agents pill were spread toward the middle, under the absolutely-centred
          activity indicator (field, 2026-11-10). */}
      <div data-testid="titlebar-left-group" style={{
        display: 'flex', alignItems: 'center', minWidth: 0,
        position: 'relative', zIndex: 1,
      }}>
      {/* Logo. Icons mode drops it: on a narrow window it wrapped onto two
          lines and pushed every live pill to the right. */}
      {!compact && <span style={{
        fontSize: '11px', fontWeight: 300,
        color: 'var(--text-muted)',
        letterSpacing: '0.15em', textTransform: 'uppercase',
        position: 'relative', zIndex: 1,
      }}>
        Mnemosyne OS
      </span>}

      {/* ── Who is listening ─────────────────────────────────────────────
          🚨 Fed by the ONE registry every microphone goes through, so it can
          never be silent about a door it does not know about. It names what
          has it, and the click cuts every one: a fact about a microphone has
          to come with a lever. */}
      {/* ── What the orb is doing ─────────────────────────────────────────
          Neutral while it works, green when it is the person's turn to speak,
          red only for a real error. An open orb microphone is the small record
          dot (and the click that cuts it), never the colour of the pill. */}
      {island && <VoiceIsland island={island} islandMax={islandMax} islandRef={islandRef} compact={compact} t={t} />}

      {shownMics.length > 0 && (
        <MicPill shownMics={shownMics} micSentence={micSentence} compact={compact} t={t} />
      )}

      {/* ── The Guard (doc 152): armed, since when, one click disarms ── */}
      <Suspense fallback={null}>
        <ErrorBoundary fallbackLabel="GuardBadge" surface="shell:guard-badge" wrapFallback={() => null}>
          <GuardBadge compact={compact} />
        </ErrorBoundary>
      </Suspense>

      {/* ── The remote agents door (doc 167 §15): lit while open, unfolds to cut an agent or close ── */}
      <Suspense fallback={null}>
        <ErrorBoundary fallbackLabel="RemoteAgentsBadge" surface="shell:remote-agents-badge" wrapFallback={() => null}>
          <RemoteAgentsBadge compact={compact} />
        </ErrorBoundary>
      </Suspense>

      {/* ── The internet cut (doc 284 §13): always in sight, one click cuts, one click reconnects ── */}
      <Suspense fallback={null}>
        <ErrorBoundary fallbackLabel="InternetCutSwitch" surface="shell:internet-cut-switch" wrapFallback={() => null}>
          <InternetCutSwitch compact={compact} />
        </ErrorBoundary>
      </Suspense>

      {/* ── The diagnostic port (doc 284): lit while agents may read the network journal, one click closes it ── */}
      <Suspense fallback={null}>
        <ErrorBoundary fallbackLabel="EgressPortBadge" surface="shell:egress-port-badge" wrapFallback={() => null}>
          <EgressPortBadge compact={compact} />
        </ErrorBoundary>
      </Suspense>

      {/* ── The command palette, always in sight (only the board has one) ── */}
      {palette && <PaletteChip compact={compact} />}
      </div>

      {/* Global activity indicator. Centred over the bar in words mode; in
          icons mode it joins the right-hand group's flow instead (see below),
          because on a narrow window a centred glyph still lands on the
          right-hand pills, and flex items cannot overlap. */}
      {!compact && renderActivity(false)}

      {/* The right-hand group. One container on purpose: with `space-between`,
          a readout added as a THIRD child of the bar would be pushed to the
          middle, straight under the absolutely-centred activity indicator. */}
      <RightGroup
        compact={compact} renderActivity={renderActivity} workReadout={workReadout} anchored={anchored}
        embedPause={embedPause} queueBusy={queueBusy} simBusy={simBusy} isMacPlatform={isMacPlatform}
        handleClose={handleClose} t={t}
      />

      {/* ── Protocol P1 — Graceful shutdown modal ─────────────────────────────────── */}
      <P1Modal
        p1Open={p1Open} setP1Open={setP1Open} activity={activity} build={build} pausing={pausing}
        pauseThenClose={pauseThenClose} doClose={doClose} t={t}
      />

      {/* ── P1 closing screen ────────────────────────────────────────────────────── */}
      <ClosingScreen
        p1Closing={p1Closing} closingWork={closingWork} closingStartedAt={closingStartedAt} closingElapsed={closingElapsed}
        closingLines={closingLines} closingAlways={closingAlways} closingStopping={closingStopping}
        stopClosingWork={stopClosingWork} stopAlwaysConsolidating={stopAlwaysConsolidating} t={t}
      />
    </div>
  );
}


// ── What the bar listens to (called from its hooks, which stay in order above) ──

type T = ReturnType<typeof useI18n>['t'];
type Setter<S> = Dispatch<SetStateAction<S>>;
/** What the activity readout shows. */
type ActivityView = {
  icon: string;
  label: string;
  sub?: string;
  progress?: number;
  color: string;
  glow: string;
  /** Put up by the folder line (so a pause can say the line waits). */
  fromQueue?: boolean;
};

/** Model downloads and the activity bus (embed, dream, sync, infer…); returns the effect's cleanup. */
function listenActivity(t: T, setActivity: Setter<ActivityView | null>): () => void {
  // ── 1. Model downloads ─────────────────────────────────────────────────────────
  // null = a download whose total is unknown (D18): counted, never at 0 %.
  const activeDownloads = new Map<string, number | null>();

  const unsubDl = window.mnemo?.model?.onDownloadProgress?.((p: {
    modelId: string;
    status: string;
    bytesReceived: number;
    bytesTotal: number;
    speedBps: number;
  }) => {
    if (p.status === 'downloading') {
      // D18: `bytesTotal: 0` is the contract's "unknown total" — null here,
      // never a bar parked at 0 %.
      const pct = p.bytesTotal > 0 ? (p.bytesReceived / p.bytesTotal) * 100 : null;
      activeDownloads.set(p.modelId, pct);
    } else {
      activeDownloads.delete(p.modelId);
    }

    if (activeDownloads.size === 0) {
      setActivity(null);
      return;
    }

    const measured = [...activeDownloads.values()].filter((v): v is number => v !== null);
    const progress = measured.length > 0 ? Math.max(...measured) : null;
    const speed = p.speedBps > 0 ? `${(p.speedBps / 1e6).toFixed(1)} MB/s` : '';
    const count = activeDownloads.size;

    // One download says WHAT it is: « Téléchargement — 0 % » named nothing.
    const what = count === 1 ? ` · ${[...activeDownloads.keys()][0]}` : ` ×${count}`;
    setActivity({
      icon: '↓',
      label: `${t('titlebar.activity.download')}${what}${progress === null ? '' : ` — ${Math.round(progress)}%`}`,
      sub: speed ? `${speed} · ${t('titlebar.doNotClose')}` : t('titlebar.doNotClose'),
      progress: progress ?? undefined,
      color: 'rgba(120,180,255,0.9)',
      glow:  'rgba(100,160,255,0.5)',
    });
  });

  // ── 2. Activity bus (embed, dream, sync, infer…) ──────────────────────────────────────
  const ACTIVITY_META: Record<string, { icon: string; color: string; glow: string }> = {
    embed:    { icon: '⬡', color: 'rgba(160,120,255,0.9)', glow: 'rgba(140,100,255,0.5)' },
    dream:    { icon: '◎', color: 'rgba(100,220,180,0.9)', glow: 'rgba(80,200,160,0.5)'  },
    sync:     { icon: '⟳', color: 'rgba(255,200,80,0.9)',  glow: 'rgba(255,180,50,0.5)'  },
    download: { icon: '↓', color: 'rgba(120,180,255,0.9)', glow: 'rgba(100,160,255,0.5)' },
    infer:    { icon: '◆', color: 'rgba(255,140,80,0.9)',  glow: 'rgba(255,120,60,0.5)'  },
    // [doc 196 §20] A smaller copy of a film being made by the encoding queue.
    encode:   { icon: '▣', color: 'rgba(120,220,255,0.9)', glow: 'rgba(100,200,255,0.5)' },
  };

  const unsubActivity = window.mnemo?.activity?.on?.((ev: {
    type: 'embed' | 'dream' | 'sync' | 'download' | 'infer' | 'encode';
    label: string;
    progress?: number;
    speed?: string;
    stage?: string;
    done?: boolean;
  }) => {
    if (ev.done) { setActivity(null); return; }
    const meta = ACTIVITY_META[ev.type] ?? ACTIVITY_META['embed'] ?? { icon: '⬡', color: 'rgba(160,120,255,0.9)', glow: 'rgba(140,100,255,0.5)' };
    setActivity({
      icon: meta.icon,
      label: ev.label,
      sub: ev.stage ?? ev.speed,
      progress: ev.progress,
      color: meta.color,
      glow:  meta.glow,
    });
  });

  return () => { unsubDl?.(); unsubActivity?.(); };
}

/**
 * The folder line (its snapshot, then its pushes) and the indexing burst of
 * single files; returns the effect's cleanup.
 */
function followIngestLine(t: T, setActivity: Setter<ActivityView | null>, setQueueBusy: Setter<boolean>): () => void {
  let idle: ReturnType<typeof setTimeout> | null = null;
  let count = 0;
  let queueEntries: IngestQueueEntry[] = [];
  let queueShowing = false;

  const lastSegment = (p: string) => {
    const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/);
    return parts[parts.length - 1] || p;
  };

  const renderQueue = () => {
    const active = queueEntries[0];
    setQueueBusy(!!active);
    if (!active) {
      // Clear only what the line itself put up — never another emitter's slot.
      if (queueShowing) { setActivity(null); queueShowing = false; }
      return;
    }
    queueShowing = true;
    const waiting = queueEntries.length - 1;
    const progress = active.fileCount > 0 ? (active.processed / active.fileCount) * 100 : 0;
    setActivity({
      icon: '⬡',
      label: `${t('titlebar.activity.queue')} — ${lastSegment(active.targetPath)}`,
      sub: `${active.processed}/${active.fileCount}` +
        (waiting > 0 ? ` · ${t('titlebar.activity.queueWaiting').replace('{count}', String(waiting))}` : ''),
      progress,
      color: 'rgba(160,120,255,0.9)',
      glow:  'rgba(140,100,255,0.5)',
      fromQueue: true,
    });
  };

  // A line formed before this window mounted must show up immediately.
  window.mnemo?.docwatch?.getQueue?.()
    .then(res => {
      if (res?.success && res.data && res.data.entries.length > 0) {
        queueEntries = res.data.entries;
        renderQueue();
      }
    })
    .catch(err => console.error('[TitleBar] ingest-queue snapshot failed:', err));

  const stopQueue = window.mnemo?.docwatch?.onQueue?.((evt: IngestQueueEvent) => {
    queueEntries = evt.entries;
    renderQueue();
  });

  const stop = window.mnemo?.docwatch?.onEvent?.((evt: { type: string; fileName?: string }) => {
    if (evt.type !== 'embedding' && evt.type !== 'ingested') return;
    if (queueEntries.length > 0) return; // the line owns the slot while it runs
    count++;
    setActivity({
      icon: '⬡',
      label: `${t('titlebar.activity.embed')}${count > 1 ? ` ×${count}` : ''}`,
      sub: evt.fileName,
      color: 'rgba(160,120,255,0.9)',
      glow:  'rgba(140,100,255,0.5)',
    });
    if (idle) clearTimeout(idle);
    idle = setTimeout(() => { setActivity(null); count = 0; idle = null; }, 3000);
  });
  return () => { stop?.(); stopQueue?.(); if (idle) clearTimeout(idle); };
}

/** The closing screen's clock; returns the effect's cleanup. */
function tickClosingClock(closingStartedAt: number | null, setClosingElapsed: Setter<number>): (() => void) | undefined {
  if (closingStartedAt === null) return;
  setClosingElapsed(Math.floor((Date.now() - closingStartedAt) / 1000));
  const id = setInterval(() => setClosingElapsed(Math.floor((Date.now() - closingStartedAt) / 1000)), 1000);
  return () => clearInterval(id);
}

/** The vectorisation pause as main pushes it; returns the effect's cleanup. */
function followEmbedPause(setEmbedPause: Setter<EmbedPauseView | null>): () => void {
  let alive = true;
  const model = window.mnemo?.model;
  model?.embedState?.()
    .then((r) => { if (alive && r?.success) setEmbedPause(r.data); })
    .catch((err: unknown) => console.warn('[TitleBar] could not read the vectorisation pause:', err));
  const off = model?.onEmbedState?.((s) => { if (alive) setEmbedPause(s); });
  return () => { alive = false; if (typeof off === 'function') off(); };
}

/** How wide the orb pill may grow beside the activity readout; returns the effect's cleanup. */
function measureIsland(
  islandRef: MutableRefObject<HTMLElement | null>, activityRef: MutableRefObject<HTMLDivElement | null>, setIslandMax: Setter<number | null>,
): (() => void) | undefined {
  const isl = islandRef.current;
  const act = activityRef.current;
  if (!isl || !act) { setIslandMax(null); return; }
  const measure = () => {
    const pill = islandRef.current;
    if (!pill) return;
    const a = act.getBoundingClientRect();
    setIslandMax(islandRoom(pill.getBoundingClientRect().left, a.left, a.width));
  };
  measure();
  if (typeof ResizeObserver === 'undefined') return;
  const ro = new ResizeObserver(measure);
  ro.observe(act);
  if (isl.parentElement) ro.observe(isl.parentElement);
  return () => ro.disconnect();
}

/** Whether the bar is too narrow for words (the auto mode); returns the effect's cleanup. */
function watchBarWidth(barRef: MutableRefObject<HTMLDivElement | null>, setBarNarrow: Setter<boolean>): (() => void) | undefined {
  const bar = barRef.current;
  if (!bar) return;
  const measure = () => setBarNarrow(isTitleBarCompact('auto', bar.getBoundingClientRect().width || null));
  measure();
  if (typeof ResizeObserver === 'undefined') return;
  const ro = new ResizeObserver(measure);
  ro.observe(bar);
  return () => ro.disconnect();
}

/** The right-hand group: the in-flow readout, the docked work readout, the pause, the window buttons. */
function RightGroup({ compact, renderActivity, workReadout, anchored, embedPause, queueBusy, simBusy, isMacPlatform, handleClose, t }: {
  compact: boolean; renderActivity(inFlow: boolean): ReactNode; workReadout: boolean; anchored: boolean;
  embedPause: EmbedPauseView | null; queueBusy: boolean; simBusy: boolean; isMacPlatform: boolean; handleClose(): Promise<void>; t: T;
}) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '10px',
      position: 'relative', zIndex: 1, minWidth: 0,
    }}>
      {compact && renderActivity(true)}

      {/* The work readout, when the human docked it here rather than leaving
          it floating over the board. */}
      {workReadout && anchored && (
        <Suspense fallback={null}>
          {/* A readout that cannot load is a readout that is not there. The
              window CONTROLS are outside this wrap on purpose: they are the
              only way to close a frameless window, and they must survive a
              chunk that did not arrive. */}
          <ErrorBoundary fallbackLabel="WorkHeaderReadout" surface="shell:work-readout" wrapFallback={() => null}>
            <WorkHeaderReadout compact={compact} />
          </ErrorBoundary>
        </Suspense>
      )}

      {/* The pause, while there is something to pause or to end. */}
      {embedPause && (embedPause.busy || queueBusy || simBusy || !!embedPause.hold) && (
        <Suspense fallback={null}>
          <ErrorBoundary fallbackLabel="EmbedHoldControl" surface="shell:embed-hold" wrapFallback={() => null}>
            <EmbedHoldControl state={embedPause} compact={compact} />
          </ErrorBoundary>
        </Suspense>
      )}

      {/* Window control buttons — hidden on macOS (native traffic lights used) */}
      {!isMacPlatform && (
        <div style={{
          display: 'flex', gap: '6px',
          WebkitAppRegion: 'no-drag' as never,
        }}>
          <WinButton type="minimize" onClick={() => window.mnemo.window.minimize()} title={t('titlebar.minimize')} />
          <WinButton type="maximize" onClick={() => window.mnemo.window.maximize()} title={t('titlebar.maximize')} />
          <WinButton type="close"    onClick={() => void handleClose()}             title={t('titlebar.close')} />
        </div>
      )}
    </div>
  );
}

// ── What the bar draws ──────────────────────────────────────────────────────

/** Global progress bar (background layer). */
function ProgressBar({ activity }: { activity: ActivityView | null }) {
  return (
    <AnimatePresence>
      {activity?.progress != null && (
        <motion.div
          key="progress-bg"
          initial={{ scaleX: 0 }}
          animate={{ scaleX: activity.progress / 100 }}
          exit={{ opacity: 0 }}
          transition={{ ease: 'easeOut', duration: 0.4 }}
          style={{
            position: 'absolute', inset: 0,
            background: `linear-gradient(90deg, ${activity.glow.replace('0.5', '0.05')} 0%, ${activity.glow.replace('0.5', '0.12')} 100%)`,
            transformOrigin: 'left',
            pointerEvents: 'none',
            zIndex: 0,
          }}
        />
      )}
    </AnimatePresence>
  );
}

/** What the orb is doing (see the note where it is drawn). */
function VoiceIsland({ island, islandMax, islandRef, compact, t }: {
  island: IslandLine; islandMax: number | null; islandRef: MutableRefObject<HTMLElement | null>; compact: boolean; t: T;
}) {
  const colour = island.tone === 'listening' ? 'var(--accent-success-text)'
    : island.tone === 'error' ? 'var(--accent-danger)' : 'var(--text-secondary)';
  const style: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 5, marginLeft: 10,
    minWidth: 0, flexShrink: 1, overflow: 'hidden',
    ...(islandMax !== null ? { maxWidth: islandMax } : {}),
    borderRadius: 6, padding: '2px 8px', fontSize: 11, fontVariantNumeric: 'tabular-nums',
    border: `1px solid ${island.tone === 'listening' ? 'var(--accent-success-border)'
      : island.tone === 'error' ? 'var(--accent-danger)' : 'var(--border-subtle)'}`,
    background: island.tone === 'listening' ? 'var(--accent-success-bg)' : 'none',
    color: colour, position: 'relative', zIndex: 1,
  };
  const body = (
    <>
      {island.recording && (
        <span
          data-testid="voice-island-rec"
          style={{
            width: 6, height: 6, borderRadius: 3, flexShrink: 0,
            background: island.tone === 'listening' ? 'var(--accent-success-text)' : 'var(--accent-danger)',
          }}
        />
      )}
      {compact ? (
        <AudioLines size={12} aria-hidden data-testid="voice-island-icon" style={{ flexShrink: 0 }} />
      ) : (
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
          {island.text}
        </span>
      )}
    </>
  );
  const title = [island.text, island.title, island.recording ? t('titlebar.micCut') : null].filter(Boolean).join('\n');
  if (compact) style.padding = '2px 6px';
  return island.recording ? (
    <button
      type="button"
      ref={(el) => { islandRef.current = el; }}
      data-testid="voice-island"
      data-tone={island.tone}
      aria-label={compact ? island.text : undefined}
      aria-live="polite"
      title={title}
      onClick={() => { cutAllMics(); }}
      style={{ ...style, WebkitAppRegion: 'no-drag', cursor: 'pointer' } as React.CSSProperties}
    >
      {body}
    </button>
  ) : (
    <span
      ref={(el) => { islandRef.current = el; }}
      data-testid="voice-island"
      data-tone={island.tone}
      aria-label={compact ? island.text : undefined}
      aria-live="polite"
      title={title}
      style={style}
    >
      {body}
    </span>
  );
}

/** Who is listening: the open microphones, one click cuts them all. */
function MicPill({ shownMics, micSentence, compact, t }: { shownMics: OpenMic[]; micSentence: string; compact: boolean; t: T }) {
  return (
    <button
      type="button"
      data-testid="mic-open"
      title={compact ? `${micSentence}\n${t('titlebar.micCut')}` : t('titlebar.micCut')}
      aria-label={compact ? `${micSentence} · ${t('titlebar.micCut')}` : undefined}
      onClick={() => { cutAllMics(); }}
      style={{
        display: 'flex', alignItems: 'center', gap: 5, marginLeft: 10,
        WebkitAppRegion: 'no-drag', cursor: 'pointer', borderRadius: 6,
        padding: compact ? '2px 6px' : '2px 8px', fontSize: 11, fontVariantNumeric: 'tabular-nums',
        border: '1px solid var(--accent-danger)',
        background: 'none', color: 'var(--accent-danger)',
      } as React.CSSProperties}
    >
      <span style={{
        width: 6, height: 6, borderRadius: 3, background: 'var(--accent-danger)',
      }} />
      {/* 🎭 Named at one, counted above: four labels in a title bar is a
          paragraph, and the number is what matters anyway. */}
      {compact ? (
        <>
          <Mic size={12} aria-hidden data-testid="mic-open-icon" />
          {shownMics.length > 1 && <span>{shownMics.length}</span>}
        </>
      ) : micSentence}
    </button>
  );
}

/** Protocol P1: the graceful shutdown question. */
function P1Modal({ p1Open, setP1Open, activity, build, pausing, pauseThenClose, doClose, t }: {
  p1Open: boolean; setP1Open: Setter<boolean>; activity: ActivityView | null; build: RunningBuild | null;
  pausing: 'idle' | 'pausing' | 'failed'; pauseThenClose(): Promise<void>; doClose(): Promise<void>; t: T;
}) {
  return (
    <AnimatePresence>
      {p1Open && (
        <motion.div
          key="p1-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          style={{
            position: 'fixed', inset: 0, zIndex: 999999,
            background: 'rgba(0,0,0,0.75)',
            backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <motion.div
            initial={{ scale: 0.92, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            style={{
              background: 'rgba(14,14,14,0.98)',
              border: '1px solid rgba(255,100,100,0.2)',
              borderRadius: '14px',
              padding: '28px 32px',
              maxWidth: '400px', width: '90%',
              boxShadow: '0 32px 80px rgba(0,0,0,0.9), 0 0 0 1px rgba(255,100,100,0.08)',
            }}
          >
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
              <motion.div
                animate={{ opacity: [1, 0.4, 1] }}
                transition={{ duration: 2, repeat: Infinity }}
                style={{ fontSize: '20px' }}
              >
                ◈
              </motion.div>
              <div>
                <div style={{ fontSize: '14px', color: 'var(--text-primary)', fontWeight: 400 }}>
                  {t('titlebar.p1.title')}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', letterSpacing: '0.05em' }}>
                  {t('titlebar.p1.badge')}
                </div>
              </div>
            </div>

            {/* Activity warning */}
            {activity && (
              <div style={{
                padding: '10px 14px', borderRadius: '8px', marginBottom: '16px',
                background: 'rgba(255,180,50,0.06)',
                border: '1px solid rgba(255,180,50,0.2)',
              }}>
                <div style={{ fontSize: '11px', color: 'rgba(255,200,80,0.9)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>{activity.icon}</span>
                  <span>{t('titlebar.p1.warning')}</span>
                </div>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  {activity.label}
                </div>
              </div>
            )}

            {/* A 3D build the close would stop: what it is, where it is, and what closing does to it */}
            {build && (
              <div data-testid="p1-build" style={{
                padding: '10px 14px', borderRadius: '8px', marginBottom: '16px',
                background: 'color-mix(in srgb, var(--warning) 6%, transparent)',
                border: '1px solid color-mix(in srgb, var(--warning) 25%, transparent)',
              }}>
                <div style={{ fontSize: '12px', color: 'var(--warning)' }}>
                  {t(build.place ? 'titlebar.p1.buildPlace' : 'titlebar.p1.buildObject')}
                </div>
                {build.step !== null && (
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    {t('titlebar.p1.buildStep', { step: build.step.toLocaleString(), of: build.of.toLocaleString() })}
                  </div>
                )}
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '6px', lineHeight: 1.5 }}>
                  {t(build.canPause ? 'titlebar.p1.buildPausable' : 'titlebar.p1.buildLost')}
                </div>
                {pausing === 'failed' && (
                  <div role="alert" style={{ fontSize: '12px', color: 'var(--danger)', marginTop: '6px' }}>
                    {t('titlebar.p1.pauseFailed')}
                  </div>
                )}
              </div>
            )}

            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: '24px' }}>
              {t('titlebar.p1.message')}
            </p>

            {/* Actions */}
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                disabled={pausing === 'pausing'}
                onClick={() => setP1Open(false)}
                style={{
                  padding: '8px 18px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
                  background: 'rgba(255,255,255,0.04)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  color: 'var(--text-muted)', transition: 'all 150ms',
                }}
                onMouseEnter={e => e.currentTarget.style.color = 'var(--text-primary)'}
                onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}
              >
                {t('titlebar.p1.cancel')}
              </button>
              {build?.canPause && (
                <button
                  disabled={pausing === 'pausing'}
                  aria-busy={pausing === 'pausing'}
                  onClick={() => void pauseThenClose()}
                  style={{
                    padding: '8px 18px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
                    background: 'var(--accent)', border: '1px solid var(--accent)', color: 'var(--text-on-accent)',
                  }}
                >
                  {pausing === 'pausing' ? t('titlebar.p1.pausing') : t('titlebar.p1.pauseAndClose')}
                </button>
              )}
              <button
                disabled={pausing === 'pausing'}
                onClick={() => { setP1Open(false); doClose(); }}
                style={{
                  padding: '8px 18px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
                  background: 'rgba(255,80,80,0.1)',
                  border: '1px solid rgba(255,100,100,0.3)',
                  color: 'rgba(255,140,140,0.9)', transition: 'all 150ms',
                }}
                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,80,80,0.18)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'rgba(255,80,80,0.1)')}
              >
                {t('titlebar.p1.confirm')}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** The P1 closing screen. */
function ClosingScreen({
  p1Closing, closingWork, closingStartedAt, closingElapsed, closingLines, closingAlways, closingStopping,
  stopClosingWork, stopAlwaysConsolidating, t,
}: {
  p1Closing: boolean; closingWork: { phase: 'facts' | 'dream' | 'done'; stage?: 'model_load' } | null;
  closingStartedAt: number | null; closingElapsed: number; closingLines: string[]; closingAlways: boolean;
  closingStopping: boolean; stopClosingWork(): void; stopAlwaysConsolidating(): void; t: T;
}) {
  return (
    <AnimatePresence>
      {p1Closing && (
        <motion.div
          key="p1-closing"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          style={{
            position: 'fixed', inset: 0, zIndex: 9999999,
            background: 'rgba(0,0,0,0.95)',
            display: 'flex', flexDirection: 'column' as const,
            alignItems: 'center', justifyContent: 'center', gap: '16px',
          }}
        >
          <motion.div
            animate={{ opacity: [1, 0.3, 1] }}
            transition={{ duration: 1.2, repeat: Infinity }}
            style={{ fontSize: '24px', color: 'rgba(255,255,255,0.3)', letterSpacing: '0.2em' }}
          >
            ∞
          </motion.div>
          <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.25)', letterSpacing: '0.15em', textTransform: 'uppercase' }}>
            {closingWork === null
              ? t('titlebar.p1.message')
              : closingWork.stage === 'model_load'
                ? (t('quit.progressModelLoad') || 'Loading the local model…')
                : closingWork.phase === 'dream'
                  ? (t('quit.progressDream') || 'Dreaming…')
                  : closingWork.phase === 'done'
                    ? (t('quit.progressDone') || 'Done')
                    : (t('quit.progressFacts') || 'Consolidating facts…')}
          </p>

          {/* The clock first: it is the half that keeps moving through the
              stretches where the engine emits nothing. */}
          {closingStartedAt !== null && (
            <div style={{
              fontFamily: 'var(--font-mono)', fontSize: '22px', lineHeight: 1.1,
              fontVariantNumeric: 'tabular-nums', color: 'rgba(255,255,255,0.4)',
            }}>
              {formatClock(closingElapsed)}
            </div>
          )}

          {/* The engine's own account. Raw lines on purpose: it IS the log. */}
          {closingLines.length > 0 && (
            <div style={{
              fontFamily: 'var(--font-mono)', fontSize: '10.5px', lineHeight: 1.7,
              color: 'rgba(255,255,255,0.22)', textAlign: 'center',
              maxWidth: '520px', width: '100%',
              whiteSpace: 'nowrap', overflow: 'hidden',
            }}>
              {closingLines.map((l, i) => (
                <div key={`${i}-${l}`} style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{l}</div>
              ))}
            </div>
          )}

          {closingWork !== null && (
            <button
              onClick={stopClosingWork}
              disabled={closingStopping}
              style={{
                marginTop: '6px', padding: '7px 16px', borderRadius: '8px',
                cursor: closingStopping ? 'default' : 'pointer',
                background: 'transparent',
                border: '1px solid rgba(255,255,255,0.18)',
                color: closingStopping ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.55)',
                fontSize: '11.5px', letterSpacing: '0.04em',
              }}
            >
              {t('quit.closeNow') || 'Close now'}
            </button>
          )}
          {/* The way back. Pre-ticked because being here means it is on, and it
              only ever goes one way: unticking. */}
          {closingWork !== null && (
            <label
              style={{
                display: 'flex', alignItems: 'flex-start', gap: '8px',
                maxWidth: '380px', marginTop: '4px',
                cursor: closingAlways ? 'pointer' : 'default',
              }}
              onClick={() => { if (closingAlways) stopAlwaysConsolidating(); }}
            >
              <input type="checkbox" checked={closingAlways} readOnly style={{ marginTop: '2px' }} />
              <span style={{ fontSize: '11px', lineHeight: 1.5, color: 'rgba(255,255,255,0.3)', textAlign: 'left' }}>
                {t('quit.always') || 'Always consolidate on close, without asking'}
                {closingAlways && (
                  <span style={{ display: 'block', color: 'rgba(255,255,255,0.22)' }}>
                    {t('quit.alwaysOffHere') || 'Untick to be asked again on the next close.'}
                  </span>
                )}
              </span>
            </label>
          )}

          {/* What the press actually bought, in the sentence the modal already uses. */}
          {closingStopping && (
            <p style={{
              maxWidth: '380px', textAlign: 'center', margin: 0,
              fontSize: '11px', lineHeight: 1.5, color: 'rgba(255,255,255,0.28)',
            }}>
              {t('quit.closingWarning')
                || 'The pass in progress stops after its current step. Your memory stays incomplete until the next consolidation, which picks up where this one left off.'}
            </p>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ── Animated orb (dynamic color per activity type) ───────────────────────────────────
function PulsingOrb({ color = 'rgba(100,180,255,0.5)' }: { color?: string }) {
  return (
    <div style={{ position: 'relative', width: '8px', height: '8px', flexShrink: 0 }}>
      <motion.div
        animate={{ scale: [1, 1.9, 1], opacity: [0.7, 0, 0.7] }}
        transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
        style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: color }}
      />
      <div style={{
        position: 'absolute', inset: '1px', borderRadius: '50%',
        background: color.replace('0.5', '0.95'),
        boxShadow: `0 0 6px ${color}`,
      }} />
    </div>
  );
}

// ── Window control button — macOS traffic light style ────────────────────────
// Uses CSS custom properties so colors adapt to light / dark theme automatically.
function WinButton({ type, onClick, title }: {
  type: 'minimize' | 'maximize' | 'close';
  onClick: () => void;
  title: string;
}) {
  const bgVar    = `var(--winbtn-${type})`;
  const hoverVar = `var(--winbtn-${type}-hover)`;

  return (
    <button
      onClick={onClick}
      title={title}
      style={{
        width: '11px',
        height: '11px',
        borderRadius: '50%',
        background: bgVar,
        border: 'none',
        cursor: 'pointer',
        transition: 'background 150ms ease-out',
        padding: 0,
        flexShrink: 0,
      }}
      onMouseEnter={e => (e.currentTarget.style.background = hoverVar)}
      onMouseLeave={e => (e.currentTarget.style.background = bgVar)}
    />
  );
}
