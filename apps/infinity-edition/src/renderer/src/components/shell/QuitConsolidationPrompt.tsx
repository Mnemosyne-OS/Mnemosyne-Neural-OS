// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * QuitConsolidationPrompt — "consolidate before closing?" modal.
 *
 * Driven from the renderer close flow (TitleBar's Protocol P1), NOT a main-side
 * window interception — a second interception collided with P1 and deadlocked
 * the close. TitleBar's doClose dispatches `mnemo:quit-consolidate` with the
 * pending count + saved prefs; this modal shows, lets the human pick WHAT to
 * consolidate (remembered), runs it, then closes the window itself.
 */
import { useState, useEffect, useCallback, useRef, useLayoutEffect } from 'react';
import { useI18n } from '../../i18n/useI18n';
// "03:12", in tabular digits that don't jitter. Shared with the closing screen,
// which shows the same pass when it runs without this modal.
import { formatClock } from '../../lib/formatClock';

/**
 * `closing` = the human hit "Close now" and the countdown is ticking. The engine
 * has already been asked to stop; the countdown is the grace it gets to land its
 * current step cleanly, and the window leaves when it expires whether or not the
 * engine answered.
 */
type Phase = 'ask' | 'running' | 'closing';

/** Seconds of grace between "Close now" and the window actually leaving. */
const CLOSE_GRACE_SECONDS = 10;

/**
 * Lines kept in the terminal. Bounded: a long dream emits hundreds, and the
 * modal must not grow a DOM node per line for a window that is about to close.
 */
const MAX_TERMINAL_LINES = 300;

interface QuitEstimate {
  conversations: number;
  factsSeconds: number | null;
  dreamSeconds: number | null;
}

interface QuitState {
  pending: number;
  config: QuitConsolidationConfig;
  estimate?: QuitEstimate;
  /**
   * Whether AUTO's pinned local route has a model ready. Three answers, not two:
   * `undefined` means nobody asked, and telling someone "no local model" when
   * the question was never put is an accusation, not a measurement.
   */
  localReady?: boolean;
}

/** "1 min 20 s" / "45 s" — compact, and never pretends to a precision it lacks. */
function formatDuration(totalSeconds: number): string {
  const s = Math.max(1, Math.round(totalSeconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return rest === 0 ? `${m} min` : `${m} min ${rest} s`;
}

const overlay: React.CSSProperties = {
  position: 'fixed', inset: 0, zIndex: 10000,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(3px)',
};

const card = (wide: boolean): React.CSSProperties => ({
  width: wide ? 560 : 380, maxWidth: '90vw', padding: '18px 18px 14px',
  borderRadius: 12, background: 'var(--bg-panel)',
  border: '1px solid var(--border-subtle)',
  boxShadow: '0 18px 50px rgba(0,0,0,0.5)',
});

/** The chrono — big enough to read from across the room while you wait. */
const chrono: React.CSSProperties = {
  fontFamily: 'var(--font-mono)',
  fontSize: 30, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums',
  color: 'var(--text-primary)',
};

const terminal: React.CSSProperties = {
  height: 168, overflowY: 'auto', overflowX: 'hidden',
  marginTop: 10, padding: '8px 10px', borderRadius: 8,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  fontFamily: 'var(--font-mono)',
  fontSize: 10.5, lineHeight: 1.6, color: 'var(--text-secondary)',
  whiteSpace: 'pre-wrap', wordBreak: 'break-word',
};

const checkRow: React.CSSProperties = {
  display: 'flex', alignItems: 'flex-start', gap: 9, padding: '7px 0', cursor: 'pointer',
};

const btn = (accent: boolean): React.CSSProperties => ({
  flex: accent ? 1.3 : 1, padding: '8px 10px', borderRadius: 8, cursor: 'pointer',
  fontSize: 12, fontWeight: accent ? 600 : 400,
  background: accent ? 'rgba(38,166,154,0.16)' : 'var(--bg-surface)',
  border: accent ? '1px solid rgba(38,166,154,0.5)' : '1px solid var(--border-subtle)',
  color: accent ? 'hsla(174,60%,62%,1)' : 'var(--text-secondary)',
});

export default function QuitConsolidationPrompt() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>('ask');
  const [pending, setPending] = useState(0);
  const [facts, setFacts] = useState(true);
  const [dream, setDream] = useState(false);
  const [always, setAlways] = useState(false);
  const [progress, setProgress] = useState<string>('');
  const [estimate, setEstimate] = useState<QuitEstimate | null>(null);
  const [localReady, setLocalReady] = useState<boolean | undefined>(undefined);
  const [countdown, setCountdown] = useState(CLOSE_GRACE_SECONDS);
  const [lines, setLines] = useState<string[]>([]);
  /** When the pass started, and a 1 Hz tick so the chrono actually moves. */
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const closeWindow = useCallback(() => { void window.mnemo.window.close(); }, []);

  /**
   * Total of the ticked legs, from MEASURED durations. Returns null when a ticked
   * leg has never been measured on this machine — the modal then says it cannot
   * tell rather than inventing a comforting number.
   */
  const etaSeconds = etaOf(estimate, facts, dream);

  // TitleBar's close flow hands off to us when there is pending content.
  useEffect(() => listenForQuit(closeWindow, {
    setPending, setFacts, setDream, setAlways, setEstimate, setLocalReady, setPhase, setProgress, setCountdown, setLines,
    setStartedAt, setElapsed, setOpen,
  }), [closeWindow]);

  // Progress while a run is in flight.
  useEffect(() => followProgress(t, setProgress, setLines), [t]);

  /**
   * The chrono. Runs through BOTH 'running' and 'closing' — the work carries on
   * during the grace countdown, so freezing the elapsed time there would say the
   * opposite of what is happening. Rule 10/13: cleared on every exit.
   */
  useEffect(() => {
    if (startedAt === null) return;
    setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(id);
  }, [startedAt]);

  // Auto-scroll the terminal, but only when the human has not scrolled up to
  // read something — yanking the view away mid-read is worse than no autoscroll.
  const termRef = useRef<HTMLDivElement | null>(null);
  const stickRef = useRef(true);
  useLayoutEffect(() => {
    const el = termRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [lines]);
  const onTermScroll = useCallback(() => {
    const el = termRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  }, []);

  const savePrefs = useCallback(() => {
    void window.mnemo.quit.setConfig({ promptEnabled: true, auto: always, options: { facts, dream } });
  }, [always, facts, dream]);

  // The phase as of NOW, readable from inside an async run that started earlier
  // (the state captured in its closure is stale by the time it resolves).
  const phaseRef = useRef<Phase>('ask');
  useEffect(() => { phaseRef.current = phase; }, [phase]);

  /**
   * Runs one consolidation pass. Also the "let it finish" path: re-issuing is
   * safe because a pass resumes rather than redoes — extraction skips by
   * checksum and the dream re-picks whichever spines still hold new material —
   * and main single-flights the facts leg so a sweep we walked away from can
   * never be started twice.
   */
  const runPass = useCallback(async () => {
    try {
      const res = await window.mnemo.quit.runConsolidation({ facts, dream });
      // Abandoned on "Close now"? Then the countdown owns the close — closing
      // here would rob the human of the seconds they were promised to change
      // their mind. A pass that finished for real closes immediately.
      const abandoned = !!(res?.result?.factsAborted || res?.result?.dream === 'aborted');
      if (abandoned && phaseRef.current === 'closing') return;
    } catch (err) {
      console.warn('[QUIT-CONSOLIDATION] run failed, closing anyway:', err);
    }
    closeWindow();
  }, [facts, dream, closeWindow]);

  const consolidate = useCallback(async () => {
    savePrefs();
    setStartedAt(Date.now());
    setPhase('running');
    await runPass();
  }, [savePrefs, runPass]);

  const defer = useCallback(() => {
    savePrefs();          // remember the checkbox choice even when deferring
    closeWindow();
  }, [savePrefs, closeWindow]);

  // Cancel the close entirely — dismiss the modal and stay in the app. The
  // window was never actually closing (the close flow handed off to us), so
  // there is nothing to abort; just hide.
  const cancel = useCallback(() => { setOpen(false); }, []);

  /**
   * "Close now" — ask the engine to stop and start the grace countdown. The stop
   * is cooperative (the step in flight lands cleanly), which is exactly what the
   * countdown pays for; when it expires the window leaves regardless.
   */
  const closeNow = useCallback(() => {
    void window.mnemo.quit.abort(true);
    setCountdown(CLOSE_GRACE_SECONDS);
    setPhase('closing');
  }, []);

  /** "Let it finish" — take the close request back and carry the pass on. */
  const letItFinish = useCallback(() => {
    void window.mnemo.quit.abort(false);
    setPhase('running');
    void runPass();
  }, [runPass]);

  // The grace countdown. Rule 10: cleared on every exit path, including the human
  // changing their mind mid-count.
  useEffect(() => {
    if (phase !== 'closing') return;
    if (countdown <= 0) { closeWindow(); return; }
    const timer = setTimeout(() => setCountdown(n => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [phase, countdown, closeWindow]);

  if (!open) return null;

  const running = phase === 'running' || phase === 'closing';

  const c: PromptCtx = {
    t, pending, facts, setFacts, dream, setDream, always, setAlways, progress, localReady, countdown, lines, elapsed,
    etaSeconds, termRef, onTermScroll, consolidate, defer, cancel, closeNow, letItFinish,
  };
  return (
    <div style={overlay} onPointerDown={e => e.stopPropagation()}>
      <div style={card(running)}>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>
          {t('quit.title') || 'Consolidate before closing?'}
        </div>
        <div style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--text-secondary)', marginBottom: 10 }}>
          {(t('quit.subtitle') || 'Mnemosyne can commit what you shared to memory before it sleeps.')
            .replace('{count}', String(pending))}
        </div>

        {phase === 'ask' && askPane(c)}

        {phase === 'running' && runningPane(c)}

        {phase === 'closing' && closingPane(c)}
      </div>
    </div>
  );
}

type Setter<V> = React.Dispatch<React.SetStateAction<V>>;
type Translate = ReturnType<typeof useI18n>['t'];

/** Every piece of state a close request resets. */
interface RequestSetters {
  setPending: Setter<number>;
  setFacts: Setter<boolean>;
  setDream: Setter<boolean>;
  setAlways: Setter<boolean>;
  setEstimate: Setter<QuitEstimate | null>;
  setLocalReady: Setter<boolean | undefined>;
  setPhase: Setter<Phase>;
  setProgress: Setter<string>;
  setCountdown: Setter<number>;
  setLines: Setter<string[]>;
  setStartedAt: Setter<number | null>;
  setElapsed: Setter<number>;
  setOpen: Setter<boolean>;
}

/** What the modal's panes read. */
interface PromptCtx {
  t: Translate;
  pending: number;
  facts: boolean;
  setFacts: Setter<boolean>;
  dream: boolean;
  setDream: Setter<boolean>;
  always: boolean;
  setAlways: Setter<boolean>;
  progress: string;
  localReady: boolean | undefined;
  countdown: number;
  lines: string[];
  elapsed: number;
  etaSeconds: number | null;
  termRef: React.MutableRefObject<HTMLDivElement | null>;
  onTermScroll: () => void;
  consolidate: () => Promise<void>;
  defer: () => void;
  cancel: () => void;
  closeNow: () => void;
  letItFinish: () => void;
}

/**
 * Total of the ticked legs, from MEASURED durations. Null when a ticked leg has never
 * been measured on this machine: the modal then says it cannot tell.
 */
function etaOf(estimate: QuitEstimate | null, facts: boolean, dream: boolean): number | null {
  if (!estimate) return null;
  let total = 0;
  if (facts) {
    if (estimate.factsSeconds === null) return null;
    total += estimate.factsSeconds;
  }
  if (dream) {
    if (estimate.dreamSeconds === null) return null;
    total += estimate.dreamSeconds;
  }
  return total > 0 ? total : null;
}

/** TitleBar's close flow hands off to the modal when there is pending content. */
function listenForQuit(closeWindow: () => void, s: RequestSetters): () => void {
  const {
    setPending, setFacts, setDream, setAlways, setEstimate, setLocalReady, setPhase, setProgress, setCountdown, setLines,
    setStartedAt, setElapsed, setOpen,
  } = s;
  const onRequest = (e: Event) => {
    const state = (e as CustomEvent<QuitState>).detail;
    if (!state) { closeWindow(); return; }
    setPending(state.pending);
    setFacts(state.config.options.facts);
    setDream(state.config.options.dream);
    setAlways(state.config.auto);
    setEstimate(state.estimate ?? null);
    setLocalReady(state.localReady);
    setPhase('ask');
    setProgress('');
    setCountdown(CLOSE_GRACE_SECONDS);
    setLines([]);
    setStartedAt(null);
    setElapsed(0);
    setOpen(true);
  };
  window.addEventListener('mnemo:quit-consolidate', onRequest);
  return () => window.removeEventListener('mnemo:quit-consolidate', onRequest);
}

/** Progress while a run is in flight: the stage, the phase, and the engine's lines. */
function followProgress(t: Translate, setProgress: Setter<string>, setLines: Setter<string[]>): () => void {
  const off = window.mnemo.quit.onProgress((p) => {
    // The stage outranks the phase: a leg waiting on weights is not the leg
    // working, and the step counter stands still for both.
    if (p.stage === 'model_load') setProgress(t('quit.progressModelLoad') || 'Loading the local model…');
    else if (p.phase === 'facts') setProgress(t('quit.progressFacts') || 'Consolidating facts…');
    else if (p.phase === 'dream') setProgress(t('quit.progressDream') || 'Dreaming…');
    else setProgress(t('quit.progressDone') || 'Done');
    const fresh = p.lines ?? [];
    if (fresh.length > 0) setLines(prev => [...prev, ...fresh].slice(-MAX_TERMINAL_LINES));
  });
  return off;
}

/** Consolidate what, and whether to ask next time. */
function askPane(c: PromptCtx): JSX.Element {
  const { t, facts, setFacts, dream, setDream, always, setAlways, localReady, etaSeconds, consolidate, defer, cancel } = c;
  return (
    <>
      <label style={checkRow} onClick={() => setFacts(v => !v)}>
        <input type="checkbox" checked={facts} readOnly style={{ marginTop: 2 }} />
        <span>
          <div style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>{t('quit.optFacts') || 'Durable facts'}</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('quit.optFactsHint') || 'Names, relationships, places (fast, local).'}</div>
        </span>
      </label>
      <label style={checkRow} onClick={() => setDream(v => !v)}>
        <input type="checkbox" checked={dream} readOnly style={{ marginTop: 2 }} />
        <span>
          <div style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>{t('quit.optDream') || 'Deep consolidation (dream)'}</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('quit.optDreamHint') || 'Associations across memories (longer).'}</div>
        </span>
      </label>

      <label style={{ ...checkRow, borderTop: '1px solid var(--border-subtle)', marginTop: 4, paddingTop: 10 }} onClick={() => setAlways(v => !v)}>
        <input type="checkbox" checked={always} readOnly style={{ marginTop: 2 }} />
        <span>
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
            {t('quit.always') || 'Always consolidate on close, without asking'}
          </div>
          {/* What ticking this actually changes. AUTO pins the local route,
              which is a different engine from the one running right here,
              and nothing said so until a close looked like it had hung.
              🎭 `undefined` is silence: nobody asked, so nothing is claimed. */}
          {localReady === true && (
            <div style={{ fontSize: 11, color: 'var(--text-muted)', paddingTop: 3 }}>
              {t('quit.alwaysHintLocal')
                || 'The silent pass runs on your local model, so it never spends credits on the way out. It is slower than the route used here.'}
            </div>
          )}
          {localReady === false && (
            <div style={{ fontSize: 11, color: 'var(--text-muted)', paddingTop: 3 }}>
              {t('quit.alwaysHintNoLocal')
                || 'No local model is ready, so the silent pass will be deferred to the nightly dream rather than going to the cloud.'}
            </div>
          )}
        </span>
      </label>

      {(facts || dream) && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)', paddingTop: 8 }}>
          {etaSeconds !== null
            ? (t('quit.eta') || 'Estimated: about {duration}, measured on your last run.')
                .replace('{duration}', formatDuration(etaSeconds))
            : (t('quit.etaUnknown') || 'Duration unknown — nothing measured on this machine yet.')}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button style={btn(true)} onClick={consolidate} disabled={!facts && !dream}>
          {t('quit.consolidate') || 'Consolidate'}
        </button>
        <button style={btn(false)} onClick={defer}>{t('quit.defer') || 'Later'}</button>
      </div>
      <button
        style={{
          width: '100%', marginTop: 8, padding: '6px', borderRadius: 8, cursor: 'pointer',
          background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: 11.5,
        }}
        onClick={cancel}
      >{t('quit.cancel') || 'Cancel — don’t close'}</button>
    </>
  );
}

/** The pass running: the chrono against the estimate, the terminal, close now. */
function runningPane(c: PromptCtx): JSX.Element {
  const { t, progress, elapsed, etaSeconds, closeNow } = c;
  /**
   * What the chrono is measured against. An estimate that has been overrun says
   * so out loud: the alternative — a bar parked at 100% or a number counting
   * down past zero — reads as a hang, which is exactly the wrong conclusion.
   */
  const etaLine = etaSeconds === null
    ? (t('quit.etaUnknown') || 'Duration unknown — nothing measured on this machine yet.')
    : elapsed <= etaSeconds
      ? (t('quit.remaining') || 'About {duration} left.').replace('{duration}', formatDuration(etaSeconds - elapsed))
      : (t('quit.overEstimate') || 'Longer than the {duration} measured last time — still working.')
          .replace('{duration}', formatDuration(etaSeconds));

  const overEstimate = etaSeconds !== null && elapsed > etaSeconds;
  const barPercent = etaSeconds === null || etaSeconds <= 0
    ? 0
    : Math.min(100, (elapsed / etaSeconds) * 100);
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 14, padding: '2px 0 6px' }}>
        <div>
          <div style={chrono}>{formatClock(elapsed)}</div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', paddingTop: 2 }}>
            {progress || (t('quit.progressFacts') || 'Consolidating…')}
          </div>
        </div>
        <div style={{ fontSize: 11, lineHeight: 1.5, color: 'var(--text-muted)', textAlign: 'right', maxWidth: 220 }}>
          {etaLine}
        </div>
      </div>

      {etaSeconds !== null && (
        <div style={{ height: 3, borderRadius: 2, background: 'var(--bg-surface)', overflow: 'hidden' }}>
          <div style={{
            height: '100%', width: `${barPercent}%`,
            background: overEstimate ? 'var(--text-muted)' : 'hsla(174,60%,52%,0.85)',
            transition: 'width 0.9s linear',
          }} />
        </div>
      )}

      {terminalPane(c)}

      <button style={{ ...btn(false), width: '100%', marginTop: 10 }} onClick={closeNow}>
        {t('quit.closeNow') || 'Close now'}
      </button>
    </div>
  );
}

/** The grace countdown: what closing now costs, the terminal, let it finish. */
function closingPane(c: PromptCtx): JSX.Element {
  const { t, countdown, letItFinish } = c;
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 14, padding: '2px 0 6px' }}>
        <div>
          <div style={{ ...chrono, color: 'var(--accent-warning-text)' }}>{formatClock(countdown)}</div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', paddingTop: 2 }}>
            {(t('quit.closingIn') || 'Closing in {seconds} s…').replace('{seconds}', String(countdown))}
          </div>
        </div>
        {/* The human is spending their own memory here — say exactly what it costs. */}
        <div style={{ fontSize: 11, lineHeight: 1.5, color: 'var(--text-muted)', textAlign: 'right', maxWidth: 260 }}>
          {t('quit.closingWarning')
            || 'The pass in progress stops after its current step. Your memory stays incomplete until the next consolidation, which picks up where this one left off.'}
        </div>
      </div>

      {terminalPane(c)}

      <button style={{ ...btn(true), width: '100%', marginTop: 10 }} onClick={letItFinish}>
        {t('quit.letItFinish') || 'Let it finish'}
      </button>
    </div>
  );
}

/** The dream's own account, live. Raw engine lines on purpose: it IS the log. */
function terminalPane(c: PromptCtx): JSX.Element {
  const { t, lines, termRef, onTermScroll } = c;
  return (
    <div ref={termRef} onScroll={onTermScroll} style={terminal}>
      {lines.length === 0
        ? <span style={{ color: 'var(--text-muted)' }}>{t('quit.terminalWaiting') || 'Waiting for the first step…'}</span>
        : lines.map((l, i) => <div key={`${i}-${l}`}>{l}</div>)}
    </div>
  );
}
