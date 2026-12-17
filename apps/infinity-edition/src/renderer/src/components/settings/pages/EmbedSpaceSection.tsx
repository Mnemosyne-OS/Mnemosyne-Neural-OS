// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EmbedSpaceSection — « encode my memory on the graphics card » (doc 160 §5).
 *
 * Lives in two places (doc 160 §10.4): Settings › Video › GPU, beside the
 * card's other uses, and Settings › Vaults, where a person looks for their
 * memory. On the Vaults page it says nothing at all on a machine where
 * nvidia-smi names no card (`hideWithoutCard`): a Mac has nothing to switch.
 * Every number on it is either counted (rows not yet in a space) or measured on
 * this machine (the card's speed, the pass's rate); none is written here.
 *
 *   - why it cannot run, in one line, when it cannot (no card, another embedder)
 *   - install: the two model files and the engine, with a real byte counter
 *   - before the switch: how many vectors move, and a measured duration
 *   - during the pass: k / n, a clock, the rate once it exists, and Stop
 *   - after: since when, and the way back (which is a second pass)
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { SettingsCard } from '../SettingsCard';
import { BetaBadge } from '../BetaBadge';
import { fmtGb, sayCode } from './embedSpaceWords';

type Status = EmbedSpaceStatus;
type InstallTick = { pct: number; stage: string; received?: number; total?: number };

/**
 * The card's measure boots the sidecar first (up to 120 s in main, doc 160
 * §3.2) and then times a batch: the renderer waits that long and a margin,
 * never forever.
 */
const BENCH_DEADLINE_MS = 180_000;

/** Minutes, rounded up, never "0 min" for work that exists. */
function minutes(seconds: number): number {
  return Math.max(1, Math.ceil(seconds / 60));
}

/** Bare content: its card (Settings › NVIDIA) carries the frame, the title and the beta badge. */
const card: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 };
const muted: React.CSSProperties = { color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.5, margin: 0 };
const button: React.CSSProperties = {
  alignSelf: 'flex-start', padding: '7px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer',
  background: 'var(--accent)', color: 'var(--text-on-accent)', border: 'none',
};
const ghost: React.CSSProperties = { ...button, background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' };

interface Props {
  /**
   * Settings › Vaults: the section brings its own card frame and draws
   * nothing until nvidia-smi has named a card. Video › GPU frames it itself
   * and always shows it (« no NVIDIA card » is an answer there).
   */
  hideWithoutCard?: boolean;
}

export default function EmbedSpaceSection({ hideWithoutCard = false }: Props) {
  const { t } = useI18n();
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [install, setInstall] = useState<InstallTick | null>(null);
  const [bench, setBench] = useState<number | null>(null);
  const [benching, setBenching] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const alive = useRef(true);

  /** The failure line: a known code in words, any other code as it came. */
  const failed = (code: string) => t('nvidia.embed.err', { code: sayCode(t, code) });

  const refresh = useCallback(() => readSpaceStatus(t, alive, setStatus, setLoadError), [t]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    return followSpace(alive, setInstall, setStatus, refresh);
  }, [refresh]);

  // The pass's clock: ticks only while a pass runs (rule 13 spirit: no idle timer).
  const running = status?.progress.running === true;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  const doInstall = async () => {
    setActionError(null);
    setInstall({ pct: 0, stage: 'start' });
    try {
      const r = await window.mnemo.embedSpace.install();
      if (!r.success) setActionError(failed(r.error ?? '?'));
    } catch (err) {
      setActionError(failed(err instanceof Error ? err.message : String(err)));
    } finally {
      if (alive.current) { setInstall(null); void refresh(); }
    }
  };

  const doBench = async () => {
    setBenching(true);
    setActionError(null);
    try {
      const r = await withDeadlineCode(window.mnemo.embedSpace.bench(), 'IPC_TIMEOUT', BENCH_DEADLINE_MS);
      if (r.success && r.data) setBench(r.data.msPerPassage);
      else setActionError(failed(r.error ?? '?'));
    } catch (err) {
      setActionError(failed(err instanceof Error ? err.message : String(err)));
    } finally {
      if (alive.current) setBenching(false);
    }
  };

  const doMigrate = async (target: 'fp32' | 'q8') => {
    setActionError(null);
    try {
      const r = await withDeadlineCode(window.mnemo.embedSpace.migrate(target), 'IPC_TIMEOUT');
      if (!r.success) setActionError(failed(r.error ?? '?'));
      else if (r.data) {
        const progress = r.data;
        setStatus((s) => (s ? { ...s, progress } : s));
      }
    } catch (err) {
      setActionError(failed(err instanceof Error ? err.message : String(err)));
    }
  };

  const doStop = async () => {
    try { await window.mnemo.embedSpace.stop(); }
    catch (err) { setActionError(failed(err instanceof Error ? err.message : String(err))); }
  };


  // On the Vaults page the card exists only for a machine with a named card:
  // while reading, or when the status cannot be read, there is nothing to
  // frame yet (the failure is logged; Video › GPU says it in full).
  if (hideWithoutCard && (loadError || !status || status.gpu === null)) {
    if (loadError) console.warn('[EMBED-SPACE] vaults page: status unreadable, section hidden:', loadError);
    return null;
  }
  const framed = (body: JSX.Element) => (hideWithoutCard
    ? <SettingsCard wide title={t('nvidia.embed.title')} aside={<BetaBadge />}>{body}</SettingsCard>
    : body);

  if (loadError) {
    return framed(<div style={card} data-testid="embed-space"><p style={muted}>{t('nvidia.embed.unreadable', { error: loadError })}</p></div>);
  }
  if (!status) {
    return framed(<div style={card} data-testid="embed-space"><p style={muted}>{t('nvidia.embed.reading')}</p></div>);
  }

  const { state, refusal, progress, files, onCard, needsInstall, toMove, backMove, elapsed, left } = spaceView(status, now);
  const c: SpaceCtx = { t, status, state, files, onCard, install, doInstall, toMove, bench, doBench, benching, doMigrate, progress, elapsed, left, doStop, backMove };

  return framed(
    <div style={card} data-testid="embed-space">
      <p style={{ margin: 0 }}>{t('nvidia.embed.sub')}</p>

      {nowLine(c)}

      {refusalLines(t, refusal.fp32)}

      {needsInstall && !running && installBlock(c)}

      {!needsInstall && refusal.fp32 === null && !onCard && !running && state.phase !== 'migrating' && switchBlock(c)}

      {running && runningBlock(c)}

      {!running && state.phase === 'migrating' && pausedBlock(c)}

      {onCard && !running && backBlock(c)}

      {status.card.lastError && <p style={muted} data-testid="embed-space-card-error">{t('nvidia.embed.cardError', { error: status.card.lastError })}</p>}
      {actionError && <p style={{ ...muted, color: 'var(--accent-danger)' }} role="alert">{actionError}</p>}
    </div>
  );
}


/** What the section's blocks read. */
interface SpaceCtx {
  t: ReturnType<typeof useI18n>['t'];
  status: Status;
  state: Status['state'];
  files: Status['files'];
  onCard: boolean;
  install: InstallTick | null;
  doInstall: () => Promise<void>;
  toMove: number | null;
  bench: number | null;
  doBench: () => Promise<void>;
  benching: boolean;
  doMigrate: (target: 'fp32' | 'q8') => Promise<void>;
  progress: Status['progress'];
  elapsed: number;
  left: number;
  doStop: () => Promise<void>;
  backMove: number | null;
}

/** Reads the status with its counts; a failure is said in words when its code is known. */
async function readSpaceStatus(t: ReturnType<typeof useI18n>['t'], alive: MutableRefObject<boolean>, setStatus: Dispatch<SetStateAction<Status | null>>, setLoadError: Dispatch<SetStateAction<string | null>>): Promise<void> {
  try {
    const r = await withDeadlineCode(window.mnemo.embedSpace.status({ counts: true }), 'IPC_TIMEOUT');
    if (!alive.current) return;
    if (r.success && r.data) { setStatus(r.data); setLoadError(null); }
    else setLoadError(r.error ?? 'status failed');
  } catch (err) {
    if (alive.current) {
      const code = err instanceof Error ? err.message : String(err);
      setLoadError(sayCode(t, code));
    }
  }
}

/** Follows the install ticks and the pass; a pass that ends reads the status again. Returns the cleanup. */
function followSpace(alive: MutableRefObject<boolean>, setInstall: Dispatch<SetStateAction<InstallTick | null>>, setStatus: Dispatch<SetStateAction<Status | null>>, refresh: () => Promise<void>): () => void {
  const offInstall = window.mnemo.embedSpace.onInstallProgress((p) => { if (alive.current) setInstall(p); });
  const offProgress = window.mnemo.embedSpace.onProgress((p) => {
    if (!alive.current) return;
    setStatus((s) => (s ? { ...s, progress: p } : s));
    if (!p.running) void refresh();
  });
  return () => { alive.current = false; offInstall(); offProgress(); };
}

/** What the status says, and what follows from it: on the card, to install, how much moves, the clock. */
function spaceView(status: Status, now: number) {
  const { state, refusal, counts, progress, files } = status;
  const onCard = state.target === 'fp32' && state.phase === 'done';
  const needsInstall = refusal.fp32 === 'ENGINE_NOT_INSTALLED' || refusal.fp32 === 'MODEL_FILE_MISSING';
  const toMove = counts?.fp32 ?? null;
  const backMove = counts?.q8 ?? null;
  const elapsed = progress.startedAt ? Math.max(0, Math.round((now - Date.parse(progress.startedAt)) / 1000)) : 0;
  const left = Math.max(0, progress.total - progress.done);
  return { state, refusal, counts, progress, files, onCard, needsInstall, toMove, backMove, elapsed, left };
}

/** Where the memory is encoded now: migrating, on the card since when, or on the CPU. */
function nowLine(c: SpaceCtx): JSX.Element {
  const { t, state, onCard, files } = c;
  return (
    <p style={muted} data-testid="embed-space-now">
      {state.phase === 'migrating'
        ? t('nvidia.embed.nowMigrating', { target: t(`nvidia.embed.space.${state.target}`) })
        : onCard
          ? t('nvidia.embed.nowCard', { date: state.finishedAt ? new Date(state.finishedAt).toLocaleDateString() : '—' })
          : files.q8 ? t('nvidia.embed.nowCpu') : t('nvidia.embed.nowCpuFp32')}
    </p>
  );
}

/** Why the card cannot be used, in one line, for the three refusals said here. */
function refusalLines(t: ReturnType<typeof useI18n>['t'], fp32: string | null): JSX.Element {
  return (
    <>
      {fp32 === 'NO_GPU' && <p style={muted} data-testid="embed-space-refusal">{t('nvidia.embed.refusal.NO_GPU')}</p>}
      {fp32 === 'GPU_PROBE_SLOW' && <p style={muted} data-testid="embed-space-refusal">{t('nvidia.embed.refusal.GPU_PROBE_SLOW')}</p>}
      {fp32 === 'EMBEDDER_NOT_LOCAL_E5' && <p style={muted} data-testid="embed-space-refusal">{t('nvidia.embed.refusal.EMBEDDER_NOT_LOCAL_E5')}</p>}
    </>
  );
}

/** The install: its ticks while it runs, else what it downloads and the button. */
function installBlock(c: SpaceCtx): JSX.Element {
  const { t, install, status, doInstall } = c;
  return (
    install ? (
      <div data-testid="embed-space-installing">
        <p style={muted}>
          {t(`nvidia.embed.stage.${install.stage}` as Parameters<typeof t>[0])}
          {install.received !== undefined && install.total ? ` · ${t('nvidia.embed.bytes', { done: fmtGb(install.received), total: fmtGb(install.total) })}` : ''}
          {` · ${t('nvidia.embed.pct', { pct: install.pct })}`}
        </p>
        <button style={ghost} onClick={() => { void window.mnemo.embedSpace.cancelInstall(); }}>{t('nvidia.embed.cancel')}</button>
      </div>
    ) : (
      <>
        <p style={muted}>{t('nvidia.embed.installWhat', { gb: fmtGb(status.downloadBytes) })}</p>
        <button style={button} onClick={() => { void doInstall(); }} data-testid="embed-space-install">{t('nvidia.embed.install')}</button>
      </>
    )
  );
}

/** Before the switch: how many vectors move, the measure or its estimate, and the switch. */
function switchBlock(c: SpaceCtx): JSX.Element {
  const { t, toMove, bench, doBench, benching, doMigrate } = c;
  return (
    <>
      <p style={muted} data-testid="embed-space-count">
        {toMove === null ? t('nvidia.embed.counting') : t('nvidia.embed.toMove', { n: toMove })}
      </p>
      {bench === null ? (
        <button style={ghost} onClick={() => { void doBench(); }} disabled={benching} data-testid="embed-space-bench">
          {benching ? t('nvidia.embed.benching') : t('nvidia.embed.bench')}
        </button>
      ) : (
        <p style={muted} data-testid="embed-space-estimate">
          {t('nvidia.embed.estimate', { ms: bench.toFixed(1), min: toMove === null ? '—' : minutes((toMove * bench) / 1000) })}
        </p>
      )}
      <p style={muted}>{t('nvidia.embed.duringPass')}</p>
      <button style={button} onClick={() => { void doMigrate('fp32'); }} disabled={toMove === null} data-testid="embed-space-go">
        {t('nvidia.embed.go', { n: toMove ?? '—' })}
      </button>
    </>
  );
}

/** During the pass: k / n, the clock, the rate once it exists, failures, and Stop. */
function runningBlock(c: SpaceCtx): JSX.Element {
  const { t, progress, elapsed, left, doStop } = c;
  return (
    <div data-testid="embed-space-running" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <p style={{ margin: 0 }}>
        {t('nvidia.embed.progress', { done: progress.done, total: progress.total })}
        {progress.current ? ` · ${progress.current}` : ''}
      </p>
      <p style={muted}>
        {t('nvidia.embed.clock', { s: elapsed })}
        {progress.rate !== null
          ? ` · ${t('nvidia.embed.rate', { r: progress.rate.toFixed(1), min: minutes(left / progress.rate) })}`
          : ''}
        {progress.failed > 0 ? ` · ${t('nvidia.embed.failed', { n: progress.failed })}` : ''}
      </p>
      <p style={muted}>{t('nvidia.embed.duringPass')}</p>
      <button style={ghost} onClick={() => { void doStop(); }} data-testid="embed-space-stop">{t('nvidia.embed.stop')}</button>
    </div>
  );
}

/** A pass that stopped before the end: why, and the way to resume it. */
function pausedBlock(c: SpaceCtx): JSX.Element {
  const { t, progress, doMigrate, state } = c;
  return (
    <div data-testid="embed-space-paused">
      <p style={muted}>
        {progress.outcome
          ? t('nvidia.embed.endedWith', { reason: t(`nvidia.embed.reason.${progress.outcome.reason ?? 'STOPPED'}` as Parameters<typeof t>[0]) })
          : t('nvidia.embed.pausedAtBoot')}
        {progress.outcome?.error ? ` (${progress.outcome.error})` : ''}
      </p>
      <button style={button} onClick={() => { void doMigrate(state.target); }} data-testid="embed-space-resume">{t('nvidia.embed.resume')}</button>
    </div>
  );
}

/** On the card: the way back, which is a second pass. */
function backBlock(c: SpaceCtx): JSX.Element {
  const { t, backMove, doMigrate, files } = c;
  return (
    <>
      <p style={muted}>{t('nvidia.embed.back', { n: backMove ?? '—' })}</p>
      <button style={ghost} onClick={() => { void doMigrate('q8'); }} disabled={!files.q8 || backMove === null} data-testid="embed-space-back">
        {t('nvidia.embed.backBtn')}
      </button>
    </>
  );
}
