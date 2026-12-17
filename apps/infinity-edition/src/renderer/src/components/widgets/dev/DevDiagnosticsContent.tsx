// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevDiagnosticsContent — what a cartridge costs the machine.
 *
 * It used to mirror, value for value, the diagnostics grid already inside the Dev
 * Console (CPU %, memory %, version, DocWatch) — a second poller for zero extra
 * information. Its job now is the half of `metrics:get` nobody displayed: the
 * worker already samples VRAM, temperatures, per-core load, disk/network
 * throughput and the process list on every tick, and all of it was dropped at the
 * type boundary.
 *
 * Chosen for someone building a cartridge, not for decoration:
 *   - GPU + VRAM, because a cartridge that triggers local inference dies on VRAM
 *     pressure long before it dies on RAM, and that failure is otherwise mute;
 *   - per-core load, because one pegged core is a blocking loop and the average
 *     hides it completely;
 *   - disk / network throughput, because a cartridge hammering the vault or the
 *     network looks identical to an idle one on a CPU gauge;
 *   - the top processes, so a dev can see their own sidecar (python/uv, whisper,
 *     a dev server) and what it is actually eating.
 *
 * An absent field means "this machine cannot tell" (no nvidia-smi, a locked-down
 * OS), and is shown as such — never as a zero, which would read as a measurement.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import DevDiagnosticsStorage from './DevDiagnosticsStorage';
import DevDiagnosticsSkinPopover from './DevDiagnosticsSkinPopover';
import { readMeterSkin, writeMeterSkin, type MeterSkin } from './devDiagnosticsSkinPrefs';
import { errorStyle, cardStyle } from './devDiagnosticsStyles';
import type { LoadedRuntime, PurgeTarget } from './devDiagnosticsTypes';
import { useI18n } from '../../../i18n/useI18n';
import { fetchAppVersionLabel, APP_VERSION_PENDING } from '../../../lib/appVersion';
import { pushSample } from '../../../lib/sparkline';
import { primaryGpu } from '../../../lib/diagnosticsFormat';
import { useFarView } from '../../../hooks/useFarView';
import { machineActivity, type WidgetActivity } from '../../../lib/widgetActivity';
import { useAgentPortStatus } from '../../../hooks/useAgentPortStatus';
import {
  AgentPortCard, AppNetworkCard, AppProcessesCard, ChartCard, CpuCard, DiagFar, DiagHeader, GpuCard, MemoryCard,
  StatusFooter, TopProcessesCard, type Metrics,
} from './DevDiagnosticsCards';

/** GB with one decimal, or "—". A 0 here would read as "measured, empty". */
const gb = (bytes: number | null): string =>
  bytes == null ? '—' : `${Math.round((bytes / 1024 ** 3) * 10) / 10} GB`;

/** Poll cadence. The handler coalesces concurrent polls, so this is cheap. */
const POLL_MS = 4000;
/** Samples kept for the live chart — 60 × 4 s ≈ the last four minutes. */
const HISTORY_SAMPLES = 60;
/** Processes listed. Enough to spot a sidecar, short enough to stay readable. */
const TOP_PROCESSES = 6;


export interface DevDiagnosticsContentProps {
  /**
   * Reports the machine's state up to the shell, which wears it on the window
   * frame. Optional: the panel is also rendered standalone (Dev Console), where
   * there is no frame to light up.
   */
  onActivity?: (activity: WidgetActivity) => void;
  /**
   * Whether the window around this panel is showing its DISTANCE layout.
   *
   * Handed down by the widget that owns the window, because the decision needs
   * the window's id — it asks not only how far the board is, but whether this
   * is the window being looked at. Absent when the panel is rendered outside
   * the canvas (the Dev Console), where the zoom alone is all there is to ask.
   */
  far?: boolean;
}

export default function DevDiagnosticsContent({ onActivity, far: farFromWindow }: DevDiagnosticsContentProps = {}) {
  const { t } = useI18n();
  const [refreshing, setRefreshing] = useState(false);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [docWatchActive, setDocWatchActive] = useState(false);
  const [appVersion, setAppVersion] = useState(APP_VERSION_PENDING);
  /** Rolling history for the live chart, one array per series. */
  const [history, setHistory] = useState<Record<'cpu' | 'mem' | 'gpu' | 'vram', number[]>>({
    cpu: [], mem: [], gpu: [], vram: [],
  });
  /**
   * Local models resident in RAM/VRAM right now, refreshed with the metrics poll.
   * null until a list has actually come back: "nothing loaded" is a claim, and
   * the distant view prints this count as one big number where a fabricated 0
   * would be indistinguishable from a measurement.
   */
  const [runtimes, setRuntimes] = useState<LoadedRuntime[] | null>(null);
  const [unloadingId, setUnloadingId] = useState<string | null>(null);
  /** The KIND being dropped from the distant view's glyph row. */
  const [unloadingKind, setUnloadingKind] = useState<LoadedRuntime['kind'] | null>(null);
  /** The kind waiting on a confirmation, or null. One click, one question. */
  const [pendingKind, setPendingKind] = useState<LoadedRuntime['kind'] | null>(null);
  const [sweeping, setSweeping] = useState(false);
  /** Outcome of the last sweep — including what was NOT dropped, and why. */
  const [sweepNote, setSweepNote] = useState<string | null>(null);
  /** Reclaimable disk. Measured on demand — walking 20 GB is not a poll job. */
  const [disk, setDisk] = useState<PurgeTarget[] | null>(null);
  const [diskBusy, setDiskBusy] = useState(false);
  /** What the disk panel is doing right now: 'measure', 'safe', or the id being purged. */
  const [diskAction, setDiskAction] = useState<string | null>(null);
  /** When the shown sizes were measured, and when a delete was last taken off them. */
  const [diskStamp, setDiskStamp] = useState<{ measuredAt: number; adjustedAt: number | null } | null>(null);
  /** Newest stamp applied: an older answer that lands late never paints over a newer one. */
  const diskStampRef = useRef(0);
  /** Target awaiting confirmation — the expensive tiers never purge on one click. */
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [diskNote, setDiskNote] = useState<string | null>(null);

  /** Which face the CPU/memory meters wear — read once, persisted per-machine. */
  const [skin, setSkin] = useState<MeterSkin>(() => readMeterSkin());
  const [skinPopoverOpen, setSkinPopoverOpen] = useState(false);
  const skinBtnRef = useRef<HTMLButtonElement>(null);

  const fetchRealData = useCallback(async function fetchRealDataImpl() {
    try {
      const m = await window.mnemo.metrics.get();
      setMetrics(m);
      setError(null);

      // Feed the chart from the SAME sample the cards show, so a spike on a
      // gauge and the bump on the line are never one poll apart.
      const gpu = primaryGpu(m.gpuInfo?.controllers);
      const vramPct = gpu?.vramTotal && gpu.vramUsed != null
        ? (gpu.vramUsed / gpu.vramTotal) * 100
        : 0;
      setHistory((prev) => ({
        // D6: a load the sampler could not read is not a 0 on the graph — the
        // line simply does not advance for that poll.
        cpu: m.cpuLoad === null || m.cpuLoad === undefined ? prev.cpu : pushSample(prev.cpu, m.cpuLoad, HISTORY_SAMPLES),
        mem: pushSample(prev.mem, m.memUsed ?? 0, HISTORY_SAMPLES),
        gpu: pushSample(prev.gpu, gpu?.utilizationGpu ?? 0, HISTORY_SAMPLES),
        vram: pushSample(prev.vram, vramPct, HISTORY_SAMPLES),
      }));
    } catch (err) {
      // Rule 11: a data panel owes the human an error state, not a frozen one.
      console.error('[DIAGNOSTICS] metrics sample failed:', err);
      setError(err instanceof Error ? err.message : String(err));
    }
    try {
      setAppVersion(await fetchAppVersionLabel());
      const dw = await window.mnemo.docwatch.isActive();
      if (dw) setDocWatchActive(dw.active);
    } catch (err) {
      console.error('[DIAGNOSTICS] status read failed:', err);
    }
    try {
      const rt = await window.mnemo.runtime.list();
      if (rt?.success && rt.data) setRuntimes(rt.data.runtimes);
    } catch (err) {
      // A failed read leaves the previous list rather than blanking the panel:
      // "no models loaded" is a claim, and we only make it when we know it.
      console.error('[DIAGNOSTICS] runtime list failed:', err);
    }
  }, []);

  /**
   * Drop every idle runtime of one kind — what the distant view's glyphs offer,
   * because at that size the question is "the voice engines", not "stt-gpu#1".
   *
   * Sequential, not Promise.all: each unload returns the NEW list, and firing
   * them together would leave the panel showing whichever answer landed last
   * rather than the state after all of them.
   */
  const handleUnloadKind = useCallback(async function handleUnloadKindImpl(kind: LoadedRuntime['kind']) {
    // null = no list has come back yet, which is not "nothing is loaded".
    const targets = (runtimes ?? []).filter(rt => rt.kind === kind && !rt.busy).map(rt => rt.id);
    if (targets.length === 0) return;
    setUnloadingKind(kind);
    setSweepNote(null);
    try {
      for (const id of targets) {
        const res = await window.mnemo.runtime.unload(id);
        if (res?.success && res.data) {
          setRuntimes(res.data.runtimes);
          if (!res.data.dropped) setSweepNote(t('devDiagnostics.runtime.stillBusy'));
        } else if (res?.error) {
          setSweepNote(res.error);
        }
      }
    } catch (err) {
      console.error('[DIAGNOSTICS] unload kind failed:', err);
      setSweepNote(err instanceof Error ? err.message : String(err));
    } finally {
      setUnloadingKind(null);
    }
  }, [runtimes, t]);

  /** Drop one runtime. `dropped: false` means it was busy — say so, don't fake success. */
  const handleUnload = useCallback(async function handleUnloadImpl(id: string) {
    setUnloadingId(id);
    setSweepNote(null);
    try {
      const res = await window.mnemo.runtime.unload(id);
      if (res?.success && res.data) {
        setRuntimes(res.data.runtimes);
        if (!res.data.dropped) setSweepNote(t('devDiagnostics.runtime.stillBusy'));
      } else if (res?.error) {
        setSweepNote(res.error);
      }
    } catch (err) {
      console.error('[DIAGNOSTICS] unload failed:', err);
      setSweepNote(err instanceof Error ? err.message : String(err));
    } finally {
      setUnloadingId(null);
    }
  }, [t]);

  /** Shows a measurement from main, unless a newer one is already on screen. */
  const applyUsage = useCallback(function applyUsageImpl(data: { targets: PurgeTarget[]; measuredAt: number; adjustedAt: number | null }) {
    const stamp = Math.max(data.measuredAt, data.adjustedAt ?? 0);
    if (stamp < diskStampRef.current) return;
    diskStampRef.current = stamp;
    setDisk(data.targets);
    setDiskStamp({ measuredAt: data.measuredAt, adjustedAt: data.adjustedAt });
  }, []);

  /**
   * The last measurement of the session, kept by main. Never walks, so it rides
   * the poll: a model deleted elsewhere shows here as soon as main took it off.
   */
  const readCachedDisk = useCallback(async function readCachedDiskImpl() {
    try {
      const res = await window.mnemo.storage.usage({ cached: true });
      if (res?.success && res.data) applyUsage(res.data);
    } catch (err) {
      console.error('[DIAGNOSTICS] cached disk usage failed:', err);
    }
  }, [applyUsage]);

  /** Measure reclaimable disk. Explicit, never on the poll — this walks tens of GB. */
  const loadDisk = useCallback(async function loadDiskImpl() {
    setDiskBusy(true);
    setDiskAction('measure');
    setDiskNote(null);
    try {
      const res = await window.mnemo.storage.usage();
      if (res?.success && res.data) applyUsage(res.data);
      else if (res?.error) setDiskNote(res.error);
    } catch (err) {
      console.error('[DIAGNOSTICS] disk usage failed:', err);
      setDiskNote(err instanceof Error ? err.message : String(err));
    } finally {
      setDiskBusy(false);
      setDiskAction(null);
    }
  }, [applyUsage]);

  /**
   * Deletes one target. Irreversible, so anything outside the `safe` tier needs a
   * second click: the first arms `confirmId`, the second goes through.
   */
  const handlePurge = useCallback(async function handlePurgeImpl(target: PurgeTarget) {
    if (target.tier !== 'safe' && confirmId !== target.id) {
      setConfirmId(target.id);
      return;
    }
    setConfirmId(null);
    setDiskBusy(true);
    setDiskAction(target.id);
    setDiskNote(null);
    try {
      const res = await window.mnemo.storage.purge(target.id);
      if (res?.success && res.data) {
        applyUsage(res.data);
        setDiskNote(t('devDiagnostics.diskPanel.freed').replace('{size}', gb(res.data.freedBytes)));
      } else if (res?.error) {
        setDiskNote(res.error);
      }
    } catch (err) {
      console.error('[DIAGNOSTICS] purge failed:', err);
      setDiskNote(err instanceof Error ? err.message : String(err));
    } finally {
      setDiskBusy(false);
      setDiskAction(null);
    }
  }, [confirmId, t, applyUsage]);

  /** Sweeps the `safe` tier only — derived data, no confirmation owed. */
  const handlePurgeSafe = useCallback(async function handlePurgeSafeImpl() {
    setConfirmId(null);
    setDiskBusy(true);
    setDiskAction('safe');
    setDiskNote(null);
    try {
      const res = await window.mnemo.storage.purgeSafe();
      if (res?.success && res.data) {
        applyUsage(res.data);
        setDiskNote(t('devDiagnostics.diskPanel.freed').replace('{size}', gb(res.data.freedBytes)));
      } else if (res?.error) {
        setDiskNote(res.error);
      }
    } catch (err) {
      console.error('[DIAGNOSTICS] safe purge failed:', err);
      setDiskNote(err instanceof Error ? err.message : String(err));
    } finally {
      setDiskBusy(false);
      setDiskAction(null);
    }
  }, [t, applyUsage]);

  /** Sweep every idle runtime. Never forces — a model mid-inference is reported, not killed. */
  const handleOptimize = useCallback(async function handleOptimizeImpl() {
    setSweeping(true);
    setSweepNote(null);
    try {
      const res = await window.mnemo.runtime.unloadIdle();
      if (res?.success && res.data) {
        setRuntimes(res.data.runtimes);
        const { unloaded, skipped } = res.data;
        setSweepNote(
          skipped.length > 0
            ? t('devDiagnostics.runtime.sweptSome')
                .replace('{n}', String(unloaded.length))
                .replace('{k}', String(skipped.length))
            : t('devDiagnostics.runtime.swept').replace('{n}', String(unloaded.length)),
        );
      } else if (res?.error) {
        setSweepNote(res.error);
      }
    } catch (err) {
      console.error('[DIAGNOSTICS] optimize failed:', err);
      setSweepNote(err instanceof Error ? err.message : String(err));
    } finally {
      setSweeping(false);
    }
  }, [t]);

  useEffect(() => {
    void fetchRealData();
    void readCachedDisk();
    const interval = setInterval(() => { void fetchRealData(); void readCachedDisk(); }, POLL_MS);
    return () => clearInterval(interval);
  }, [fetchRealData, readCachedDisk]);

  /**
   * Distance rules the layout. The panel keeps polling either way — the four
   * minutes of chart history are what you came back for when you zoom in, and
   * unmounting the content to save a 4 s poll would throw them away.
   */
  /**
   * Who answers the agents on 7799 — this process, or a headless daemon left
   * over from a session. It belongs on THIS panel rather than in a widget of
   * its own: same family as the counters around it (a fact about the machine),
   * and it is the one fault that leaves no trace anywhere else on screen.
   */
  const agentPort = useAgentPortStatus();

  const zoomOnlyFar = useFarView();
  const far = farFromWindow ?? zoomOnlyFar;

  /**
   * The machine's state, handed to the frame. Derived from the same sample the
   * body shows — the ring is never a second opinion, and it can only say
   * "calm" about counters that were actually read.
   */
  const activity = machineActivity({
    error: error !== null,
    cpuPct: metrics?.cpuLoad ?? null,
    memPct: metrics?.memUsed ?? null,
    gpuPct: primaryGpu(metrics?.gpuInfo?.controllers)?.utilizationGpu ?? null,
    busyRuntimes: (runtimes ?? []).filter((rt) => rt.busy).length,
  });
  useEffect(() => {
    onActivity?.(activity);
  }, [activity, onActivity]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchRealData();
    setRefreshing(false);
  };

  // null = not measured (D6): the meter draws a dash, not 0 %.
  const cpuLoad = metrics?.cpuLoad === null || metrics?.cpuLoad === undefined ? null : Math.round(metrics.cpuLoad);
  const memUsed = Math.round(metrics?.memUsed ?? 0);
  const memTotal = Math.round((metrics?.memTotal ?? 0) * 10) / 10;
  const gpus = metrics?.gpuInfo?.controllers ?? [];
  const processes = [...(metrics?.processList ?? [])]
    .sort((a, b) => b.cpu - a.cpu)
    .slice(0, TOP_PROCESSES);

  if (far) {
    return (
      <DiagFar docWatchActive={docWatchActive} error={error} gpus={gpus} handleUnloadKind={handleUnloadKind} memTotal={memTotal} memUsed={memUsed} metrics={metrics} pendingKind={pendingKind} runtimes={runtimes} setPendingKind={setPendingKind} skin={skin} t={t} unloadingKind={unloadingKind} />
    );
  }

  return (
    <div style={{ ...rootStyle, position: 'relative' }}>
      {/* Header */}
      <DiagHeader handleRefresh={handleRefresh} refreshing={refreshing} setSkinPopoverOpen={setSkinPopoverOpen} skinBtnRef={skinBtnRef} t={t} />

      <DevDiagnosticsSkinPopover
        open={skinPopoverOpen}
        onClose={() => setSkinPopoverOpen(false)}
        triggerRef={skinBtnRef}
        skin={skin}
        onChangeSkin={(next) => {
          setSkin(next);
          writeMeterSkin(next);
        }}
      />

      {error && (
        <div style={errorStyle}>{t('devDiagnostics.error').replace('{error}', error)}</div>
      )}

      {/* Agents — drawn as soon as an answer is in, including "unreadable": a
          line that appears only when something is wrong is a line nobody can
          read the absence of. */}
      <AgentPortCard agentPort={agentPort} t={t} />

      {/* CPU + memory */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
        <CpuCard cpuLoad={cpuLoad} metrics={metrics} skin={skin} t={t} />

        <MemoryCard memTotal={memTotal} memUsed={memUsed} metrics={metrics} skin={skin} t={t} />
      </div>

      {/* Live chart — the shape of the load, which no instant gauge can show:
          a steady 40% and a 40% that just spiked from 5% read identically on a
          bar and mean opposite things while profiling a cartridge. */}
      <ChartCard history={history} t={t} />

      {/* GPU — the one a cartridge running local inference actually dies on */}
      <GpuCard gpus={gpus} t={t} />

      {/* Held in memory + reclaimable on disk — the two ACTIONABLE panels. */}
      <DevDiagnosticsStorage
        runtimes={runtimes ?? []}
        disk={disk}
        unloadingId={unloadingId}
        sweeping={sweeping}
        sweepNote={sweepNote}
        diskBusy={diskBusy}
        diskAction={diskAction}
        diskStamp={diskStamp}
        diskNote={diskNote}
        confirmId={confirmId}
        handleUnload={handleUnload}
        handleOptimize={handleOptimize}
        handlePurge={handlePurge}
        handlePurgeSafe={handlePurgeSafe}
        loadDisk={loadDisk}
        gb={gb}
        cardStyle={cardStyle}
        t={t}
      />

      {/* What MNEMOSYNE itself sent — the number no OS counter can give.
          Cumulative totals, not rates: a different unit from the B/s rows above,
          and labelled as such so the two are never read as the same thing. */}
      <AppNetworkCard metrics={metrics} t={t} />

      {/* OUR processes, named. The machine-wide list below cannot answer
          "which of my windows is heavy": it is sorted by CPU and capped at
          fifteen, so an idle window holding two gigabytes never appears in it. */}
      <AppProcessesCard metrics={metrics} t={t} />

      {/* Top processes — where a dev finds their own sidecar */}
      <TopProcessesCard processes={processes} t={t} />

      {/* Footer: the two rows that were this widget's only unique content */}
      <StatusFooter appVersion={appVersion} docWatchActive={docWatchActive} t={t} />
    </div>
  );
}

const rootStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', flex: 1, padding: '20px',
  overflowY: 'auto', gap: '16px', background: 'transparent',
  fontFamily: 'system-ui, -apple-system, sans-serif',
};
