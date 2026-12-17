// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { HardDrive, RefreshCw, Zap } from 'lucide-react';
import { cardHeaderStyle, subLineStyle, runtimeRowStyle, syncBtnStyle } from './devDiagnosticsStyles';
import RuntimeRows from '../../ui/RuntimeRows';
import type { LoadedRuntime, PurgeTarget } from './devDiagnosticsTypes';

/**
 * DevDiagnosticsStorage — the two panels of the diagnostics widget that are
 * ACTIONABLE rather than observational: what Mnemosyne is holding in memory
 * (with the unload that frees it) and what it is holding on disk (with the
 * purge that reclaims it).
 *
 * They sit together because they are the only place in the app that can free
 * resources, and both follow the same rule: an absent size renders "—", never
 * 0 — a zero here would read as a measurement, which is exactly the kind of
 * fabricated value the rest of the app refuses to show.
 */
export interface DevDiagnosticsStorageProps {
  /** Loaded runtimes with their resident size; [] when nothing is loaded. */
  runtimes: LoadedRuntime[];
  /** Reclaimable disk entries; null while unread. */
  disk: PurgeTarget[] | null;
  unloadingId: string | null;
  sweeping: boolean;
  sweepNote: string | null;
  diskBusy: boolean;
  /** What the disk panel is doing: 'measure', 'safe', or the id being purged; null when idle. */
  diskAction?: string | null;
  /** When the sizes were measured, and when a delete was last taken off them; null = never measured. */
  diskStamp?: { measuredAt: number; adjustedAt: number | null } | null;
  diskNote: string | null;
  /** The purge awaiting confirmation — destructive actions ask twice. */
  confirmId: string | null;
  handleUnload: (id: string) => void;
  handleOptimize: () => void;
  handlePurge: (target: PurgeTarget) => void;
  handlePurgeSafe: () => void;
  loadDisk: () => void;
  /** Byte formatter shared with the rest of the widget ("—" when absent). */
  gb: (bytes: number | null) => string;
  cardStyle: React.CSSProperties;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export default function DevDiagnosticsStorage({
  runtimes, disk, unloadingId, sweeping, sweepNote, diskBusy, diskAction = null, diskStamp = null, diskNote,
  confirmId, handleUnload, handleOptimize, handlePurge, handlePurgeSafe,
  loadDisk, gb, cardStyle, t,
}: DevDiagnosticsStorageProps) {
  // ABSENT ≠ 0: the total sums the rows that were measured, and is "—" when none was.
  const measured = (disk ?? []).filter(target => target.bytes != null);
  const total = measured.length > 0 ? measured.reduce((sum, target) => sum + (target.bytes ?? 0), 0) : null;
  const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <>
    {/* What MNEMOSYNE is HOLDING — the only panel here that is actionable.
        Local models stay resident so the next request is fast; that trade goes
        stale the moment you move on. Unloading is safe by construction: every
        runtime re-warms on its next request, so the cost of a wrong drop is
        latency, never a failure. Busy runtimes are never offered. */}
    <div style={cardStyle}>
      <div style={{ ...cardHeaderStyle, justifyContent: 'space-between' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <HardDrive size={14} style={{ color: 'var(--accent-success-text)' }} />
          {t('devDiagnostics.runtime.title')}
        </span>
        <button
          onClick={handleOptimize}
          disabled={sweeping || runtimes.length === 0}
          style={{
            ...syncBtnStyle,
            opacity: sweeping || runtimes.length === 0 ? 0.45 : 1,
            cursor: sweeping || runtimes.length === 0 ? 'default' : 'pointer',
          }}
        >
          <Zap size={12} />
          {t('devDiagnostics.runtime.optimize')}
        </button>
      </div>

      <p style={{ ...subLineStyle, margin: '0 0 10px' }}>{t('devDiagnostics.runtime.hint')}</p>

      {/* The rows themselves live in ui/RuntimeRows: the memory gate in front of
          the orb shows the same list, and the rules inside it ("—" for an
          unknown size, never a button on a busy runtime) must not exist twice. */}
      <RuntimeRows
        runtimes={runtimes}
        unloadingId={unloadingId}
        onUnload={handleUnload}
        rowStyle={runtimeRowStyle}
        btnStyle={syncBtnStyle}
        t={t}
      />

      {sweepNote && (
        <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)', marginTop: '10px' }}>
          {sweepNote}
        </div>
      )}
    </div>

    {/* Reclaimable DISK. Nothing in the app could reach this before: the
        factory wipe deliberately spares the model weights and the whole OS
        cache root, because losing them buys nothing on a reset and costs
        hours — which left ~22 GB with no middle ground. Measured on demand,
        never on the poll: this walks tens of gigabytes. */}
    <div style={cardStyle}>
      <div style={{ ...cardHeaderStyle, justifyContent: 'space-between' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <HardDrive size={14} style={{ color: 'var(--accent-warning-text)' }} />
          {t('devDiagnostics.diskPanel.title')}
        </span>
        <span style={{ display: 'flex', gap: '6px' }}>
          {/* The global mnemo-spin class: an inline `animation: spin` only turned
              when another widget happened to inject a `spin` keyframe. */}
          <button onClick={() => void loadDisk()} disabled={diskBusy} style={{ ...syncBtnStyle, opacity: diskBusy && diskAction !== 'measure' ? 0.45 : 1 }}>
            <RefreshCw size={12} className={diskAction === 'measure' ? 'mnemo-spin' : undefined} />
            {diskAction === 'measure'
              ? t('devDiagnostics.diskPanel.measuring')
              : disk === null ? t('devDiagnostics.diskPanel.measure') : t('devDiagnostics.diskPanel.remeasure')}
          </button>
          {disk !== null && (
            <button onClick={() => void handlePurgeSafe()} disabled={diskBusy} style={{ ...syncBtnStyle, opacity: diskBusy && diskAction !== 'safe' ? 0.45 : 1 }}>
              <Zap size={12} className={diskAction === 'safe' ? 'mnemo-spin' : undefined} />
              {diskAction === 'safe' ? t('devDiagnostics.diskPanel.deleting') : t('devDiagnostics.diskPanel.cleanSafe')}
            </button>
          )}
        </span>
      </div>

      <p style={{ ...subLineStyle, margin: '0 0 10px' }}>{t('devDiagnostics.diskPanel.hint')}</p>

      {diskAction === 'measure' && (
        <p style={{ ...subLineStyle, margin: '0 0 10px' }}>{t('devDiagnostics.diskPanel.measuringHint')}</p>
      )}

      {disk !== null && diskStamp && (
        <div data-testid="disk-total" style={{ ...runtimeRowStyle, alignItems: 'baseline' }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '11.5px', color: 'var(--text-primary)', fontWeight: 600 }}>
              {t('devDiagnostics.diskPanel.total')}
            </div>
            <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)', marginTop: '2px' }}>
              {t('devDiagnostics.diskPanel.measuredAt', { time: clock(diskStamp.measuredAt) })}
              {diskStamp.adjustedAt != null && diskStamp.adjustedAt > diskStamp.measuredAt
                ? ` · ${t('devDiagnostics.diskPanel.adjustedAt', { time: clock(diskStamp.adjustedAt) })}`
                : ''}
            </div>
          </div>
          <span style={{ fontSize: '13px', color: 'var(--text-primary)', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
            {gb(total)}
          </span>
        </div>
      )}

      {disk?.map(target => {
        const armed = confirmId === target.id;
        // Tier is the CONSEQUENCE of deleting, not the size: safe = derived
        // data, redownload = bandwidth, reinstall = a Python venv rebuild.
        const tierColor = target.tier === 'safe'
          ? 'var(--accent-success-text)'
          : target.tier === 'redownload'
            ? 'var(--accent-warning-text)'
            : 'var(--accent-danger-text, #ff5555)';
        return (
          <div key={target.id} style={runtimeRowStyle}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: '11.5px', color: 'var(--text-primary)', fontWeight: 600 }}>
                {t(`devDiagnostics.diskPanel.target.${target.id}`)}
              </div>
              <div style={{ fontSize: '10.5px', color: tierColor, marginTop: '2px' }}>
                {t(`devDiagnostics.diskPanel.tier.${target.tier}`)}
              </div>
            </div>
            <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
              {gb(target.bytes)}
            </span>
            <button
              onClick={() => void handlePurge(target)}
              disabled={diskBusy || target.bytes == null}
              style={{
                ...syncBtnStyle,
                opacity: diskBusy || target.bytes == null ? 0.45 : 1,
                cursor: diskBusy || target.bytes == null ? 'not-allowed' : 'pointer',
                color: armed ? 'var(--accent-danger-text, #ff5555)' : undefined,
                borderColor: armed ? 'var(--accent-danger-border, rgba(255,68,68,0.4))' : undefined,
              }}
            >
              {diskAction === target.id
                ? t('devDiagnostics.diskPanel.deleting')
                : armed ? t('devDiagnostics.diskPanel.confirm') : t('devDiagnostics.diskPanel.purge')}
            </button>
          </div>
        );
      })}

      {diskNote && (
        <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)', marginTop: '10px' }}>
          {diskNote}
        </div>
      )}
    </div>
    </>
  );
}
