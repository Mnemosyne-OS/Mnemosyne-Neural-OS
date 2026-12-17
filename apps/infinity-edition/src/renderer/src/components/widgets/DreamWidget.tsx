// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DreamWidget — the Dream State dashboard (doc 54).
 *
 * The morning-review surface: engine status, the deep-dream "sleep now"
 * control, the consolidation ledgers with their governance actions
 * (approve / revoke / reset), and the task→tier routing table (local vs
 * cloud per background task). Everything the night wrote is re-readable
 * and undoable here — proposed, never silently applied.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import WidgetShell from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';

interface Props {
  id: WidgetId;
  initialX: number;
  initialY: number;
  zIndex: number;
  canvasRef: React.RefObject<HTMLDivElement | null>;
  others: WidgetRect[];
  onFocus: () => void;
  onClose: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
}


// The card/pill/button surfaces, the ledger status colours, the wake starfield
// and the spine humanizer are shared with the sections extracted below.
import { humanizeSpine, smallBtn, WAKE_ACK_KEY } from './dream/dreamStyles';
import DreamWakeReport from './dream/DreamWakeReport';
import BridgeExplorer from './dream/BridgeExplorer';
import {
  DeepDreamCard, DreamIdleCards, DreamLedgersCard, DreamRoutingCard, DreamStatusCard,
  type ConsolidationDetail, type Dashboard, type DreamConfig, type DreamConfigPatch, type RoutePref,
} from './dream/DreamCards';
import { withIpcTimeout } from '../../lib/ipcTimeout';

export default function DreamWidget(props: Props) {
  const { t } = useI18n();
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [cfg, setCfg] = useState<DreamConfig | null>(null);
  const [wakeReport, setWakeReport] = useState(false);
  const [restartNote, setRestartNote] = useState(false);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async function loadImpl() {
    try {
      const [res, cfgRes] = await Promise.all([
        window.mnemo.dream.getDashboard(),
        window.mnemo.dream.getConfig(),
      ]);
      if (res.success && res.data) {
        setDash(res.data);
        setError('');
        // Morning wake report: a completed run the human hasn't greeted yet.
        const lastRun = res.data.lastRun;
        if (lastRun?.finishedAt && !lastRun.running) {
          const acked = localStorage.getItem(WAKE_ACK_KEY);
          if (acked !== (lastRun.startedAt ?? '')) setWakeReport(true);
        }
      }
      else setError(res.error ?? 'unknown');
      if (cfgRes.success && cfgRes.data) setCfg(cfgRes.data.config);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  /**
   * Saves the changed fields ONLY: main lays them over the config it holds.
   * Sending the widget's whole copy wrote back, from a read made when the
   * widget opened, whatever Settings › Dream had changed since: the dream
   * categories, and since 2026-11-14 the hours of the automatic dream.
   * `categories: {}` is what the bridge requires, and it changes none.
   */
  const saveCfg = useCallback(async function saveCfgImpl(patch: DreamConfigPatch) {
    if (!cfg) return;
    try {
      const res = await withIpcTimeout(window.mnemo.dream.setConfig({ categories: {}, ...patch }), 'dream.setConfig');
      if (!res.success) {
        setError(res.error === 'CONFIG_WRITE_FAILED' ? t('dreamSettings.configWriteFailed') : res.error ?? 'config save failed');
        return;
      }
      if (res.data?.requiresRestart) setRestartNote(true);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [cfg, load, t]);

  useEffect(() => { void load(); }, [load]);

  // Poll while a deep dream runs; always cleared on unmount (rule 10/13).
  useEffect(function pollWhileDreaming() {
    if (dash?.deepDream?.running) {
      pollRef.current = setInterval(() => { void load(); }, 2500);
      return () => { if (pollRef.current) clearInterval(pollRef.current); };
    }
    return undefined;
  }, [dash?.deepDream?.running, load]);

  /**
   * Why the engine is not up — the four cases main now separates
   * (main/dream/dreamIdleReason). Only ONE of them is worth waiting on, and the
   * widget used to wait on all of them: on a fresh install with no workspace it
   * showed "Listening to the dream engine…" forever, which reads exactly like a
   * loader that never resolves. Null while the engine IS up.
   *
   * Falls back to the old boolean so a mismatched payload keeps the previous
   * behaviour rather than rendering nothing.
   */
  const idle = dash && !dash.enabled
    ? (dash.idle ?? (dash.initializing ? 'mounting' : 'disabled'))
    : null;

  // [BOOT-RACE] At boot the dashboard answers enabled:false + idle:'mounting'
  // while the vaults are still mounting — re-poll until the engine settles so
  // the widget never sticks on a stale "disabled" banner. Self-clearing: the
  // condition flips as soon as the engine reports enabled (or truly disabled).
  const bootInitializing = idle === 'mounting';
  useEffect(() => {
    if (bootInitializing) {
      const timer = setInterval(() => { void load(); }, 3000);
      return () => clearInterval(timer);
    }
    return undefined;
  }, [bootInitializing, load]);

  const runDeepDream = useCallback(async function runDeepDreamImpl() {
    setStarting(true);
    try {
      const res = await window.mnemo.dream.runDeepDream();
      if (!res.success) setError(res.error ?? 'could not start');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  }, [load]);

  const stopDeepDream = useCallback(async function stopDeepDreamImpl() {
    try { await window.mnemo.dream.stopDeepDream(); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }, [load]);

  // ── Expandable detail + explained revoke ────────────────────────────────────
  // "On a juste les titres" fix: each ledger row opens to show WHAT the night
  // actually wrote (the consolidated synthesis + its per-vault sources), and
  // revoke asks an EXPLAINED confirmation instead of firing on one click.
  const [openId, setOpenId] = useState<number | null>(null);
  const [details, setDetails] = useState<Record<number, ConsolidationDetail | 'loading' | 'error'>>({});
  const [confirmRevokeId, setConfirmRevokeId] = useState<number | null>(null);

  const toggleDetail = useCallback(async function toggleDetailImpl(id: number) {
    setConfirmRevokeId(null);
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id);
    setDetails(prev => (prev[id] && prev[id] !== 'error') ? prev : { ...prev, [id]: 'loading' });
    try {
      const res = await window.mnemo.dream.getConsolidation(id);
      if (res.success && res.data) {
        const d = res.data;
        setDetails(prev => ({ ...prev, [id]: {
          ledger: d.ledger, model: d.model, route: d.route, gate: d.gate,
          updatedAt: d.updatedAt, sources: d.sources,
        } }));
      } else {
        setDetails(prev => ({ ...prev, [id]: 'error' }));
      }
    } catch {
      setDetails(prev => ({ ...prev, [id]: 'error' }));
    }
  }, [openId]);

  const review = useCallback(async function reviewImpl(id: number, action: 'approve' | 'revoke' | 'reset') {
    setBusyId(id);
    setConfirmRevokeId(null);
    try {
      const res = await window.mnemo.dream.reviewConsolidation({ id, action });
      if (!res.success) setError(res.error ?? 'action failed');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }, [load]);

  const setRoute = useCallback(async function setRouteImpl(taskId: string, patch: { pref?: RoutePref; localModelId?: string }) {
    if (!dash) return;
    const tasks: Record<string, { route: RoutePref; localModelId?: string; cloudModelId?: string }> = {};
    for (const r of dash.routing) {
      const mine = r.id === taskId;
      tasks[r.id] = {
        route: mine && patch.pref !== undefined ? patch.pref : r.pref,
        localModelId: (mine && patch.localModelId !== undefined ? patch.localModelId : r.localModelId) || undefined,
        cloudModelId: r.cloudModelId || undefined,
      };
    }
    try {
      const res = await window.mnemo.tasks.setRouting({ tasks });
      if (!res.success) setError(res.error ?? 'routing save failed');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [dash, load]);

  const greetMorning = useCallback(function greetMorningImpl() {
    const startedAt = dash?.lastRun?.startedAt ?? '';
    try { localStorage.setItem(WAKE_ACK_KEY, startedAt); }
    catch (err) { console.warn('wake ack persist failed:', err); }
    setWakeReport(false);
  }, [dash?.lastRun?.startedAt]);

  const dd = dash?.deepDream ?? null;
  const running = !!dd?.running;

  // Morning report material — what the night actually wrote.
  const night = dash?.lastRun ?? null;
  const nightTopics = nightTopicsOf(dash, night);
  const nightMinutes = nightMinutesOf(night);
  const phaseLabel = (phase: string): string => {
    switch (phase) {
      case 'idle':        return t('dreamlab.phase_idle');
      case 'spine-sort':  return t('dreamlab.phase_sort');
      // The three passes between the sort and the topics: each can run for
      // minutes, and without a label the pill showed the code name itself.
      case 'conv-facts':  return t('dreamlab.phase_conv_facts');
      case 'octave':      return t('dreamlab.phase_octave');
      case 'octave-vec':  return t('dreamlab.phase_octave_vec');
      case 'consolidate': return t('dreamlab.phase_consolidate');
      case 'bridges':     return t('dreamlab.phase_bridges');
      case 'done':        return t('dreamlab.phase_done');
      default:            return phase;
    }
  };
  const taskLabel = (id: string): string => {
    switch (id) {
      case 'spine.sort':        return t('dreamlab.task_spine_sort');
      case 'dream.consolidate': return t('dreamlab.task_consolidate');
      case 'dream.interpret':   return t('dreamlab.task_interpret');
      default:                  return id;
    }
  };

  return (
    <WidgetShell
      {...props}
      icon="☾"
      title={t('dreamlab.title')}
      initW={560}
      initH={620}
      minW={420}
      minH={380}
      canMaximize={false}
      canResize={true}
      headerActions={
        <button style={smallBtn} onClick={() => { setLoading(true); void load(); }} title={t('dreamlab.refresh')}>
          ⟳
        </button>
      }
    >
      <div style={{
        flex: 1, display: 'flex', flexDirection: 'column', gap: '10px',
        background: 'var(--bg-surface)', overflowY: 'auto', padding: '12px',
        minHeight: 0, color: 'var(--text-secondary)', fontSize: '12px',
      }}>
        {/* ── 3 states: loading / error / data ─────────────────────────────── */}
        {loading && (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
            {t('dreamlab.loading')}
          </div>
        )}
        {!loading && error && (
          <div style={{
            padding: 12, borderRadius: 8, border: '1px solid var(--danger, #f87171)',
            color: 'var(--danger, #f87171)', background: 'rgba(248,113,113,0.08)',
          }}>
            {t('dreamlab.error')} — {error}
          </div>
        )}

        {/* ── Morning wake report — the night's dream, greeted once ────────── */}
        {!loading && !error && wakeReport && night && (
          <DreamWakeReport
            night={night}
            nightTopics={nightTopics}
            nightMinutes={nightMinutes}
            onGreet={greetMorning}
            t={t}
          />
        )}

        {restartNote && (
          <div style={{
            padding: 10, borderRadius: 8, border: '1px solid var(--warning, #facc15)',
            color: 'var(--warning, #facc15)', background: 'rgba(250,204,21,0.08)', fontSize: '11px',
          }}>
            {t('dreamlab.restart_needed')}
          </div>
        )}

        <DreamIdleCards cfg={cfg} idle={idle} load={load} loading={loading} saveCfg={saveCfg} setLoading={setLoading} t={t} wakeReport={wakeReport} />

        {!loading && !wakeReport && dash && dash.enabled && (
          <>
            {/* ── Engine status ────────────────────────────────────────────── */}
            <DreamStatusCard cfg={cfg} dash={dash} phaseLabel={phaseLabel} running={running} saveCfg={saveCfg} setExplorerOpen={setExplorerOpen} t={t} />

            {/* ── Deep dream (forced dodo mode) ─────────────────────────────── */}
            <DeepDreamCard dd={dd} phaseLabel={phaseLabel} runDeepDream={runDeepDream} running={running} starting={starting} stopDeepDream={stopDeepDream} t={t} />

            {/* ── Task → engine routing (doc 54) ────────────────────────────── */}
            <DreamRoutingCard dash={dash} setRoute={setRoute} t={t} taskLabel={taskLabel} />

            {/* ── Consolidation ledgers + governance ────────────────────────── */}
            <DreamLedgersCard busyId={busyId} confirmRevokeId={confirmRevokeId} dash={dash} details={details} openId={openId} review={review} setConfirmRevokeId={setConfirmRevokeId} t={t} toggleDetail={toggleDetail} />
          </>
        )}
      </div>
      {explorerOpen && <BridgeExplorer onClose={() => setExplorerOpen(false)} />}
    </WidgetShell>
  );
}

/** The topics the last night wrote: ledgers updated since it started, at most eight. */
function nightTopicsOf(dash: Dashboard | null, night: Dashboard['lastRun'] | null): string[] {
  return (night?.startedAt && dash)
    ? dash.consolidations
        .filter(c => c.updatedAt >= (night.startedAt ?? ''))
        .map(c => humanizeSpine(c.spine))
        .slice(0, 8)
    : [];
}

/** How long the last night ran, in minutes (at least one), or 0 when it has no end. */
function nightMinutesOf(night: Dashboard['lastRun'] | null): number {
  return (night?.startedAt && night?.finishedAt)
    ? Math.max(1, Math.round((new Date(night.finishedAt).getTime() - new Date(night.startedAt).getTime()) / 60000))
    : 0;
}
