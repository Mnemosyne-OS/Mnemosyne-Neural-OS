// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The cards of the diagnostics panel (DevDiagnosticsContent): the distant
 * layout, the header, the agents line, CPU, memory, the live chart, the GPUs,
 * Mnemosyne's own traffic and processes, the busiest processes and the status
 * footer. Each is drawn from the props the panel hands it; the panel owns the
 * poll, every state and every action.
 */
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { useI18n } from '../../../i18n/useI18n';
import { Activity, Cpu, HardDrive, RefreshCw, Zap, ArrowDownUp, Thermometer, Settings, AppWindow } from 'lucide-react';
import DevDiagnosticsFar from './DevDiagnosticsFar';
import RacingGauge from './RacingGauge';
import type { MeterSkin } from './devDiagnosticsSkinPrefs';
import {
  titleStyle, syncBtnStyle, cardStyle, cardHeaderStyle, subLineStyle,
  coreBgStyle, processRowStyle, statusPanelStyle, meterBgStyle, meterFillStyle,
} from './devDiagnosticsStyles';
import type { LoadedRuntime } from './devDiagnosticsTypes';
import { loadLevel, LOAD_COLOR, perSecond, totalBytes, primaryGpu } from '../../../lib/diagnosticsFormat';
import { describeProcess, formatProcessCost } from '../../../lib/appProcessLabel';
import UnloadConfirmModal from '../../ui/UnloadConfirmModal';
import { skipsUnloadConfirm, setSkipUnloadConfirm } from '../../ui/unloadConfirmPref';
import type { AgentPortReading } from '../../../hooks/useAgentPortStatus';
import LiveChart from './LiveChart';

type T = ReturnType<typeof useI18n>['t'];

/**
 * Derived from the API rather than re-declared: the interfaces in global.d.ts are
 * file-local, not ambient, so a component cannot name them — and a hand-copied
 * duplicate is exactly how the renderer ended up blind to half these fields.
 */
export type Metrics = Awaited<ReturnType<typeof window.mnemo.metrics.get>>;
type Gpu = NonNullable<NonNullable<Metrics['gpuInfo']>['controllers']>[number];
type Proc = NonNullable<Metrics['processList']>[number];

/** The distant layout: the same sample, nullable all the way out, and the unload question. */
export function DiagFar({ docWatchActive, error, gpus, handleUnloadKind, memTotal, memUsed, metrics, pendingKind, runtimes, setPendingKind, skin, t, unloadingKind }: {
  docWatchActive: boolean;
  error: string | null;
  gpus: Gpu[];
  handleUnloadKind: (kind: LoadedRuntime['kind']) => Promise<void>;
  memTotal: number;
  memUsed: number;
  metrics: Metrics | null;
  pendingKind: LoadedRuntime['kind'] | null;
  runtimes: LoadedRuntime[] | null;
  setPendingKind: Dispatch<SetStateAction<LoadedRuntime['kind'] | null>>;
  skin: MeterSkin;
  t: T;
  unloadingKind: LoadedRuntime['kind'] | null;
}) {
  // The same sample the detailed panel would show, kept NULLABLE all the way
  // out: the `?? 0` above is safe next to a label and a bar, and would read as
  // a measured zero once it is the biggest thing on the widget.
  const primary = primaryGpu(gpus);
  // Narrowed into locals for the same reason as the GPU card below: VRAM is
  // optional per platform, and reading it back off `primary` needs assertions.
  const vramTotalMb = primary?.vramTotal;
  const vramUsedMb = primary?.vramUsed;
  const hasVram = typeof vramTotalMb === 'number' && vramTotalMb > 0 && typeof vramUsedMb === 'number';
  const asGb = (mb: number) => Math.round((mb / 1024) * 10) / 10;
  // Raw byte totals for the loaded-models weight gauge — a different unit
  // from the GB labels above on purpose, so kindWeightPct in the far view
  // never has to re-derive bytes from an already-rounded display string.
  const memTotalBytes = metrics?.memTotal != null ? metrics.memTotal * 1024 ** 3 : null;
  const vramTotalBytes = typeof vramTotalMb === 'number' ? vramTotalMb * 1024 ** 2 : null;
  return (
    <>
    <DevDiagnosticsFar
      cpuPct={metrics?.cpuLoad ?? null}
      memPct={metrics?.memUsed ?? null}
      memLabel={metrics ? `${Math.round(memUsed * memTotal / 100)} / ${memTotal} GB` : null}
      gpuPct={primary?.utilizationGpu ?? null}
      vramLabel={hasVram ? `${asGb(vramUsedMb)} / ${asGb(vramTotalMb)} GB` : '—'}
      hasGpu={gpus.length > 0}
      runtimes={runtimes}
      docWatchActive={docWatchActive}
      error={error}
      skin={skin}
      memTotalBytes={memTotalBytes}
      vramTotalBytes={vramTotalBytes}
      onUnloadKind={kind => {
        // Ask, unless this human has said not to. A glyph is one click from
        // across the board and easy to land by accident.
        if (skipsUnloadConfirm()) void handleUnloadKind(kind);
        else setPendingKind(kind);
      }}
      unloadingKind={unloadingKind}
      t={t}
    />
    {pendingKind && (
      <UnloadConfirmModal
        what={t(`devDiagnostics.runtime.kind.${pendingKind}`)}
        t={t}
        onCancel={() => setPendingKind(null)}
        onConfirm={(skip) => {
          // Persisted only on a CONFIRM: ticking then cancelling would arm
          // every future click from a dialog that was dismissed.
          setSkipUnloadConfirm(skip);
          const kind = pendingKind;
          setPendingKind(null);
          void handleUnloadKind(kind);
        }}
      />
    )}
    </>
  );
}

/** The title, the meter skin button and « sync ». */
export function DiagHeader({ handleRefresh, refreshing, setSkinPopoverOpen, skinBtnRef, t }: { handleRefresh: () => Promise<void>; refreshing: boolean; setSkinPopoverOpen: Dispatch<SetStateAction<boolean>>; skinBtnRef: RefObject<HTMLButtonElement>; t: T }) {
  return (
    <>
      <div style={headerStyle}>
        <div>
          <h2 style={titleStyle}>
            <Activity size={18} style={{ color: 'var(--accent-success-text)' }} />
            {t('devDiagnostics.title')}
          </h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
            {t('devDiagnostics.subtitle')}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            ref={skinBtnRef}
            data-testid="diagnostics-skin-btn"
            onClick={() => setSkinPopoverOpen(v => !v)}
            title={t('devDiagnostics.skinTitle')}
            aria-label={t('devDiagnostics.skinTitle')}
            style={{
              ...syncBtnStyle, background: 'transparent',
              borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)',
              padding: '6px 8px',
            }}
          >
            <Settings size={12} />
          </button>
          <button onClick={handleRefresh} disabled={refreshing} style={syncBtnStyle}>
            <RefreshCw size={12} style={{ animation: refreshing ? 'spin 1s linear infinite' : 'none' }} />
            {t('devDiagnostics.sync')}
          </button>
        </div>
      </div>
    </>
  );
}

/** Who answers the agents, once an answer is in. */
export function AgentPortCard({ agentPort, t }: { agentPort: AgentPortReading; t: T }) {
  return (
    <>
      {agentPort.kind !== 'loading' && (
        <div
          data-testid="diagnostics-agent-port"
          style={{
            ...cardStyle,
            borderColor: agentPort.kind === 'read' && !agentPort.status.serving
              ? 'var(--accent-warning-text, var(--border-subtle))'
              : 'var(--border-subtle)',
          }}
        >
          <div style={cardHeaderStyle}>
            <ArrowDownUp size={14} style={{ color: 'var(--text-secondary)' }} />
            {t('about.agents.title')}
          </div>
          <div style={{ fontSize: '13px', color: 'var(--text-primary)', lineHeight: 1.45 }}>
            {agentPort.kind === 'unknown' && t('about.agents.unknown')}
            {agentPort.kind === 'read' && (agentPort.status.serving
              ? t('about.agents.serving', { port: String(agentPort.status.port) })
              : t('about.agents.notServing', { port: String(agentPort.status.port) }))}
          </div>
          <div style={subLineStyle}>
            {agentPort.kind === 'unknown' && '—'}
            {agentPort.kind === 'read' && agentPort.status.serving && agentPort.status.clients !== null && (agentPort.status.clients === 0
              ? t('about.agents.none')
              : t('about.agents.connected', {
                  clients: String(agentPort.status.clients),
                  apps: String(agentPort.status.apps ?? '—'),
                }))}
            {agentPort.kind === 'read' && !agentPort.status.serving && t('about.agents.notServingHint')}
          </div>
        </div>
      )}
    </>
  );
}

/** CPU load, model and speed, per-core load, temperature. */
export function CpuCard({ cpuLoad, metrics, skin, t }: { cpuLoad: number | null; metrics: Metrics | null; skin: MeterSkin; t: T }) {
  return (
    <>
      <div style={cardStyle}>
        <Meter
          icon={<Cpu size={14} style={{ color: 'var(--accent-success-text)' }} />}
          label={t('devDiagnostics.cpuLoad')}
          pct={cpuLoad}
          skin={skin}
        />
        <div style={subLineStyle}>
          {metrics?.cpuModel ?? t('devDiagnostics.unknownCpu')}
          {metrics?.cpuSpeed ? ` · ${metrics.cpuSpeed} GHz` : ''}
        </div>
        {/* Per-core: the average cannot show a single saturated core. */}
        {metrics?.cpuCores && metrics.cpuCores.length > 0 && (
          <div style={{ display: 'flex', gap: '2px', marginTop: '8px' }} title={t('devDiagnostics.perCore')}>
            {metrics.cpuCores.map((core, i) => (
              <div key={i} style={coreBgStyle}>
                <div style={{
                  height: `${Math.min(100, Math.max(0, core))}%`,
                  background: LOAD_COLOR[loadLevel(core)],
                  borderRadius: '2px',
                  transition: 'height 300ms ease-out',
                }} />
              </div>
            ))}
          </div>
        )}
        {metrics?.tempCpu != null && (
          <div style={{ ...subLineStyle, display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Thermometer size={11} /> {metrics.tempCpu}°C
          </div>
        )}
      </div>
    </>
  );
}

/** Memory, and the disk and network throughput rows. */
export function MemoryCard({ memTotal, memUsed, metrics, skin, t }: { memTotal: number; memUsed: number; metrics: Metrics | null; skin: MeterSkin; t: T }) {
  return (
    <>
      <div style={cardStyle}>
        <Meter
          icon={<HardDrive size={14} style={{ color: 'var(--accent-success-text)' }} />}
          label={t('devDiagnostics.memory')}
          pct={memUsed}
          skin={skin}
        />
        <div style={{ ...subLineStyle, textAlign: 'right' }}>
          {Math.round(memUsed * memTotal / 100)}GB / {memTotal}GB
        </div>
        {/* Both rows always render once sampled: an unreadable counter shows
            "—" rather than vanishing, so a dev knows this machine cannot
            measure it instead of wondering where the line went. */}
        {metrics && (
          <div style={{ marginTop: '10px', borderTop: '1px solid var(--border-subtle)', paddingTop: '8px' }}>
            <IoRow
              label={t('devDiagnostics.disk')}
              value={metrics.diskStats
                ? `↓ ${perSecond(metrics.diskStats.readSpeedBytes)}  ↑ ${perSecond(metrics.diskStats.writeSpeedBytes)}`
                : '—'}
              title={metrics.diskStats ? undefined : t('devDiagnostics.ioUnavailable')}
            />
            <IoRow
              label={t('devDiagnostics.network')}
              value={metrics.netStats
                ? `↓ ${perSecond(metrics.netStats.rxSpeedBytes)}  ↑ ${perSecond(metrics.netStats.txSpeedBytes)}`
                : '—'}
              title={metrics.netStats ? undefined : t('devDiagnostics.ioUnavailable')}
            />
          </div>
        )}
      </div>
    </>
  );
}

/** The live chart of the last four minutes. */
export function ChartCard({ history, t }: { history: Record<'cpu' | 'mem' | 'gpu' | 'vram', number[]>; t: T }) {
  return (
    <>
      <div style={cardStyle}>
        <div style={{ ...cardHeaderStyle, marginBottom: '10px' }}>
          <Activity size={14} style={{ color: 'var(--accent-success-text)' }} />
          {t('devDiagnostics.chart')}
          <span style={{ marginLeft: 'auto', fontSize: '10px', fontWeight: 400, color: 'var(--text-muted)' }}>
            {t('devDiagnostics.chartWindow')}
          </span>
        </div>
        <LiveChart
          series={[
            { key: 'cpu', label: t('devDiagnostics.cpuLoad'), color: 'var(--accent-success-text, #00ff88)', values: history.cpu },
            { key: 'mem', label: t('devDiagnostics.memory'), color: 'var(--accent-warning-text, #f59e0b)', values: history.mem },
            { key: 'gpu', label: t('devDiagnostics.gpu'), color: 'var(--accent-info-text, #60a5fa)', values: history.gpu },
            { key: 'vram', label: t('devDiagnostics.vram'), color: 'var(--accent-obsidian-text)', values: history.vram },
          ]}
          emptyLabel={t('devDiagnostics.chartWaiting')}
        />
      </div>
    </>
  );
}

/** Each GPU: load, VRAM, temperature. */
export function GpuCard({ gpus, t }: { gpus: Gpu[]; t: T }) {
  return (
    <>
      <div style={cardStyle}>
        <div style={{ ...cardHeaderStyle, marginBottom: gpus.length ? '10px' : 0 }}>
          <Zap size={14} style={{ color: 'var(--accent-success-text)' }} />
          {t('devDiagnostics.gpu')}
        </div>
        {gpus.length === 0 ? (
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            {t('devDiagnostics.gpuUnavailable')}
          </div>
        ) : gpus.map((gpu, i) => {
          // Narrow once into locals: VRAM is optional per platform, and reading
          // it back off `gpu` later would need assertions the linter rightly bans.
          const vramTotalMb = gpu.vramTotal;
          const vramUsedMb = gpu.vramUsed;
          const hasVram = typeof vramTotalMb === 'number' && vramTotalMb > 0 && typeof vramUsedMb === 'number';
          const vramPct = hasVram ? Math.round((vramUsedMb / vramTotalMb) * 100) : null;
          const gb = (mb: number) => Math.round((mb / 1024) * 10) / 10;
          const vramLabel = hasVram ? `${gb(vramUsedMb)} / ${gb(vramTotalMb)} GB` : '—';
          return (
            <div key={i} style={{ marginBottom: i < gpus.length - 1 ? '12px' : 0 }}>
              <div style={{ fontSize: '11.5px', color: 'var(--text-primary)', fontWeight: 600 }}>{gpu.model}</div>
              <div style={{ display: 'flex', gap: '14px', marginTop: '6px', flexWrap: 'wrap' }}>
                <Stat label={t('devDiagnostics.gpuLoad')} value={gpu.utilizationGpu != null ? `${gpu.utilizationGpu}%` : '—'} pct={gpu.utilizationGpu} />
                <Stat
                  label={t('devDiagnostics.vram')}
                  value={vramLabel}
                  pct={vramPct ?? undefined}
                />
                <Stat label={t('devDiagnostics.temp')} value={gpu.temperatureGpu != null ? `${gpu.temperatureGpu}°C` : '—'} />
              </div>
              {vramPct != null && (
                <div style={{ ...meterBgStyle, marginTop: '8px' }}>
                  <div style={{ ...meterFillStyle, width: `${vramPct}%`, background: LOAD_COLOR[loadLevel(vramPct)] }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

/** What Mnemosyne itself sent and received, per bucket. */
export function AppNetworkCard({ metrics, t }: { metrics: Metrics | null; t: T }) {
  return (
    <>
      {metrics?.appNetwork && (
        <div style={cardStyle}>
          <div style={{ ...cardHeaderStyle, marginBottom: '4px' }}>
            <ArrowDownUp size={14} style={{ color: 'var(--accent-success-text)' }} />
            {t('devDiagnostics.appNetwork')}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginBottom: '8px' }}>
            {t('devDiagnostics.appNetworkHint')}
          </div>
          <div style={{ display: 'flex', gap: '18px', marginBottom: '8px' }}>
            <Stat label={t('devDiagnostics.received')} value={totalBytes(metrics.appNetwork.receivedBytes)} />
            <Stat label={t('devDiagnostics.sent')} value={totalBytes(metrics.appNetwork.sentBytes)} />
            <Stat label={t('devDiagnostics.requests')} value={String(metrics.appNetwork.requests)} />
          </div>
          {(['cloud', 'gate', 'models', 'other'] as const).map((bucket) => {
            const b = metrics.appNetwork?.byBucket[bucket];
            if (!b || (b.sentBytes === 0 && b.receivedBytes === 0)) return null;
            return (
              <IoRow
                key={bucket}
                label={t(`devDiagnostics.bucket.${bucket}`)}
                value={`↓ ${totalBytes(b.receivedBytes)}  ↑ ${totalBytes(b.sentBytes)}`}
              />
            );
          })}
        </div>
      )}
    </>
  );
}

/** Mnemosyne's own processes, named. */
export function AppProcessesCard({ metrics, t }: { metrics: Metrics | null; t: T }) {
  return (
    <>
      {metrics?.appProcesses && metrics.appProcesses.rows.length > 0 && (
        <div style={cardStyle}>
          <div style={{ ...cardHeaderStyle, marginBottom: '4px' }}>
            <AppWindow size={14} style={{ color: 'var(--accent-success-text)' }} />
            {t('devDiagnostics.appProcesses')}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginBottom: '8px' }}>
            {t('devDiagnostics.appProcessesHint')}
          </div>
          <div style={{ display: 'flex', gap: '18px', marginBottom: '8px' }}>
            <Stat
              label={t('devDiagnostics.appProcessesSum')}
              /* `≥` when a row would not report its memory: a sum missing a
                 term is a floor, and printing it bare would claim a total. */
              value={`${metrics.appProcesses.partial ? '≥ ' : ''}${totalBytes(metrics.appProcesses.chromiumMemBytes)}`}
            />
          </div>
          {metrics.appProcesses.rows.map((row) => {
            const label = describeProcess(row);
            return (
              <div key={row.pid} style={processRowStyle}>
                <span style={{ color: 'var(--text-primary)', fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {t(label.key, label.params)}
                  <span style={{ color: 'var(--text-muted)', fontFamily: 'monospace', fontSize: '10px' }}>{` · ${row.pid}`}</span>
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: '10.5px', whiteSpace: 'nowrap' }}>
                  {formatProcessCost(row, totalBytes)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

/** The busiest processes of the machine. */
export function TopProcessesCard({ processes, t }: { processes: Proc[]; t: T }) {
  return (
    <>
      {processes.length > 0 && (
        <div style={cardStyle}>
          <div style={{ ...cardHeaderStyle, marginBottom: '8px' }}>
            <ArrowDownUp size={14} style={{ color: 'var(--accent-success-text)' }} />
            {t('devDiagnostics.topProcesses')}
          </div>
          {processes.map((p) => (
            <div key={p.pid} style={processRowStyle}>
              <span style={{ color: 'var(--text-primary)', fontFamily: 'monospace', fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {p.name}
              </span>
              <span style={{ color: 'var(--text-muted)', fontSize: '10.5px', whiteSpace: 'nowrap' }}>
                {Math.round(p.cpu)}% · {Math.round(p.ram)} MB
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** The version and DocWatch rows. */
export function StatusFooter({ appVersion, docWatchActive, t }: { appVersion: string; docWatchActive: boolean; t: T }) {
  return (
    <>
      <div style={statusPanelStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', paddingBottom: '6px', borderBottom: '1px solid var(--border-subtle)' }}>
          <span style={{ color: 'var(--text-secondary)' }}>{t('devDiagnostics.version')}</span>
          <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontFamily: 'monospace' }}>{appVersion}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
          <span style={{ color: 'var(--text-secondary)' }}>{t('devDiagnostics.docwatch')}</span>
          <span style={{
            color: docWatchActive ? 'var(--accent-success-text)' : 'var(--accent-warning-text)',
            fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px',
          }}>
            <span style={{
              width: '6px', height: '6px', borderRadius: '50%',
              background: docWatchActive ? 'var(--accent-success-text)' : 'var(--accent-warning-text)',
            }} />
            {docWatchActive ? t('devDiagnostics.active') : t('devDiagnostics.disabled')}
          </span>
        </div>
      </div>
    </>
  );
}

/** `pct: null` = not measured (D6): a dash and an empty bar, never 0 %. */
function Meter({ icon, label, pct, skin }: { icon: React.ReactNode; label: string; pct: number | null; skin: MeterSkin }) {
  const color = pct === null ? 'var(--text-muted)' : LOAD_COLOR[loadLevel(pct)];
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
        <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          {icon}{label}
        </span>
        <span style={{ fontSize: '14px', fontWeight: 700, color }}>{pct === null ? '—' : `${pct}%`}</span>
      </div>
      {skin === 'gauge' ? (
        // Absent ≠ zero: an unmeasured load draws NO needle — a dial parked at
        // 0 % under a header that prints "—" is the panel contradicting itself
        // (the far view's showGauge makes the same call).
        pct !== null && <RacingGauge pct={pct} />
      ) : (
        <div style={meterBgStyle}>
          <div style={{ ...meterFillStyle, width: `${pct ?? 0}%`, background: color }} />
        </div>
      )}
    </>
  );
}

function Stat({ label, value, pct }: { label: string; value: string; pct?: number }) {
  return (
    <div>
      <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</div>
      <div style={{ fontSize: '12px', fontWeight: 600, color: pct != null ? LOAD_COLOR[loadLevel(pct)] : 'var(--text-primary)' }}>{value}</div>
    </div>
  );
}

function IoRow({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px', marginTop: '3px' }} title={title}>
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
      <span style={{ color: 'var(--text-secondary)', fontFamily: 'monospace' }}>{value}</span>
    </div>
  );
}

const headerStyle: React.CSSProperties = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
  borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px',
};
