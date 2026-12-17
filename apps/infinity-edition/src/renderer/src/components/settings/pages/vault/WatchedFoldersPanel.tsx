// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WatchedFoldersPanel — [F11] the "watched folders" observability modal.
 *
 * Per vault: every DocWatch target with its LIVE state — does the path exist
 * on disk, is it currently watched by chokidar, its depth/extensions contract,
 * and the last event the engine saw for it — plus the engine-level startup
 * error when there is one. This is the panel that answers "is my folder
 * actually watched?" in ten seconds (doc 57 F11).
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Radio } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';

type WatchState = NonNullable<Awaited<ReturnType<typeof window.mnemo.docwatch.getWatchState>>['data']>;

const badge = (bg: string, border: string, color: string): React.CSSProperties => ({
  fontSize: '9.5px', padding: '2px 8px', borderRadius: 999, whiteSpace: 'nowrap',
  background: bg, border: `1px solid ${border}`, color, flexShrink: 0,
});

const chip: React.CSSProperties = {
  fontSize: '9.5px', padding: '1px 6px', borderRadius: 5,
  border: '1px solid var(--border-subtle)', color: 'var(--text-muted)',
  fontFamily: 'monospace', whiteSpace: 'nowrap',
};

/** Reads the snapshot; only the newest read may write (`gen`). */
async function runLoad(
  gen: { current: number },
  t: ReturnType<typeof useI18n>['t'],
  setLoading: (v: boolean) => void,
  setError: (v: string | null) => void,
  setState: (v: WatchState) => void,
): Promise<void> {
  const mine = ++gen.current;
  setLoading(true);
  setError(null);
  try {
    const res = await window.mnemo.docwatch.getWatchState();
    if (mine !== gen.current) return;
    if (res.success && res.data) setState(res.data);
    else setError(res.error?.trim() || t('common.errNoReason'));
  } catch (err) {
    if (mine !== gen.current) return;
    setError(err instanceof Error ? err.message : String(err));
  } finally {
    if (mine === gen.current) setLoading(false);
  }
}

/** The time left of a wave, in minutes past 90 s, else in seconds (at least one). */
function waveEta(t: ReturnType<typeof useI18n>['t'], seconds: number | null): string | null {
  if (seconds === null) return null;
  return seconds >= 90
    ? t('ingestWave.etaMin').replace('{n}', String(Math.round(seconds / 60)))
    : t('ingestWave.etaSec').replace('{n}', String(Math.max(1, Math.round(seconds))));
}

/** The wave's status, in words. */
function waveStatusLabel(t: ReturnType<typeof useI18n>['t'], status: NonNullable<WatchState['vaults'][number]['wave']>['status']): string {
  switch (status) {
    case 'census':    return t('watchedFolders.waveCensus');
    case 'pending':   return t('watchedFolders.wavePending');
    case 'throttled': return t('watchedFolders.waveThrottled');
    default:          return t('watchedFolders.waveRunning');
  }
}

/** A target's live state: disabled, missing, watched, or waiting. */
function targetBadge(t: ReturnType<typeof useI18n>['t'], tgt: WatchState['vaults'][number]['targets'][number]): JSX.Element {
  if (!tgt.enabled) {
    return <span style={badge('rgba(255,255,255,0.04)', 'var(--border-subtle)', 'var(--text-muted)')}>⏸ {t('watchedFolders.disabled')}</span>;
  }
  if (!tgt.exists) {
    return <span style={badge('rgba(239,68,68,0.10)', 'rgba(239,68,68,0.4)', 'hsla(0,75%,68%,1)')}>✕ {t('watchedFolders.missing')}</span>;
  }
  if (tgt.watchedNow) {
    return <span style={badge('rgba(74,222,128,0.10)', 'rgba(74,222,128,0.35)', 'hsla(140,60%,60%,1)')}>● {t('watchedFolders.live')}</span>;
  }
  return <span style={badge('rgba(250,204,21,0.10)', 'rgba(250,204,21,0.35)', 'hsla(48,90%,60%,1)')}>◌ {t('watchedFolders.pending')}</span>;
}

/** [WAVE] Live catch-up wave: status + progress x/y + rate + ETA. */
function waveBox(t: ReturnType<typeof useI18n>['t'], wave: NonNullable<WatchState['vaults'][number]['wave']>): JSX.Element {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: 5,
      padding: '7px 9px', borderRadius: 7,
      background: 'rgba(167,139,250,0.07)', border: '1px solid rgba(167,139,250,0.25)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 10.5, fontWeight: 600, color: 'hsla(258,85%,78%,1)' }}>
          {waveStatusLabel(t, wave.status)}
        </span>
        {wave.fileCount > 0 && (
          <span style={{ fontSize: 10, color: 'var(--text-secondary)', marginLeft: 'auto' }}>
            {t('watchedFolders.waveProgress')
              .replace('{x}', String(wave.processed))
              .replace('{y}', String(wave.fileCount))}
          </span>
        )}
      </div>
      {(wave.status === 'running' || wave.status === 'throttled') && wave.fileCount > 0 && (
        <>
          <div style={{ height: 4, borderRadius: 999, background: 'rgba(255,255,255,0.06)', overflow: 'hidden' }}>
            <div style={{
              height: '100%', borderRadius: 999,
              width: `${Math.min(100, (wave.processed / wave.fileCount) * 100)}%`,
              background: 'hsla(258,85%,70%,0.85)', transition: 'width 0.4s ease',
            }} />
          </div>
          <div style={{ display: 'flex', gap: 8, fontSize: 9.5, color: 'var(--text-muted)' }}>
            {wave.ratePerMin > 0 && (
              <span>{t('watchedFolders.waveRate').replace('{rate}', String(wave.ratePerMin))}</span>
            )}
            {waveEta(t, wave.etaSeconds) && (
              <span>{t('watchedFolders.waveEta').replace('{eta}', waveEta(t, wave.etaSeconds) ?? '')}</span>
            )}
            {wave.errors > 0 && (
              <span style={{ color: 'hsla(0,75%,68%,1)' }}>
                {t('watchedFolders.waveErrors').replace('{count}', String(wave.errors))}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** One target: its path, its badge, its contract chips and its last event. */
function targetRow(t: ReturnType<typeof useI18n>['t'], tgt: WatchState['vaults'][number]['targets'][number]): JSX.Element {
  return (
    <div key={tgt.path} style={{
      display: 'flex', flexDirection: 'column', gap: 4,
      padding: '6px 8px', borderRadius: 7, background: 'rgba(255,255,255,0.02)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{
          flex: 1, fontSize: 10.5, fontFamily: 'monospace', color: 'var(--text-secondary)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', direction: 'rtl', textAlign: 'left',
        }} title={tgt.path}>{tgt.path}</span>
        {targetBadge(t, tgt)}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span style={chip}>{t('watchedFolders.depth')} {tgt.depth === -1 ? '∞' : tgt.depth}</span>
        {tgt.extensions.length > 0 && <span style={chip}>{tgt.extensions.join(' ')}</span>}
        {tgt.deferred && (
          <span
            style={{ ...chip, color: 'hsla(48,90%,60%,1)', borderColor: 'rgba(250,204,21,0.35)' }}
            title={new Date(tgt.deferred.deferredAt).toLocaleString()}
          >
            ⏸ {t('watchedFolders.deferredBadge').replace('{count}', String(tgt.deferred.fileCount))}
          </span>
        )}
        {/* [POLICY] Standing rule visibility — the door has a label. */}
        {tgt.autoApprove && (
          <span
            style={{ ...chip, color: 'hsla(140,60%,60%,1)', borderColor: 'rgba(74,222,128,0.35)' }}
            title={t('watchedFolders.autoApproveTooltip')
              .replace('{patterns}', tgt.autoApprove.patterns.join(', '))
              .replace('{hours}', String(tgt.autoApprove.quarantineHours ?? 24))}
          >
            ⚖ {t('watchedFolders.autoApproveBadge')}
          </span>
        )}
        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', marginLeft: 'auto' }}>
          {tgt.lastEvent
            ? `${tgt.lastEvent.type} · ${tgt.lastEvent.fileName} · ${new Date(tgt.lastEvent.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
            : t('watchedFolders.noEvent')}
        </span>
      </div>
    </div>
  );
}

/** One vault: its watcher, its wave, and its targets. */
function vaultCard(t: ReturnType<typeof useI18n>['t'], v: WatchState['vaults'][number]): JSX.Element {
  return (
    <div key={v.vaultId} style={{
      border: '1px solid var(--border-subtle)', borderRadius: 10,
      padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{
          width: 7, height: 7, borderRadius: '50%', flexShrink: 0,
          background: v.watcherLive ? 'hsla(140,60%,55%,1)' : 'var(--text-muted)',
          boxShadow: v.watcherLive ? '0 0 5px hsla(140,60%,55%,0.7)' : 'none',
        }} />
        <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{v.vaultName}</span>
      </div>

        {v.wave && v.wave.status !== 'completed' && v.wave.status !== 'deferred' && waveBox(t, v.wave)}

      {/* A card with a name and nothing under it reads as a panel that
          failed to load. A vault bound with no target says so. */}
      {v.targets.length === 0 && (
        <div style={{ fontSize: 10.5, color: 'var(--text-muted)', padding: '2px 2px 4px' }}>
          {t('watchedFolders.noTarget')}
        </div>
      )}

        {v.targets.map(tgt => targetRow(t, tgt))}
    </div>
  );
}

/** The snapshot: the engine line, nothing watched, or one card per vault. */
function stateBlock(t: ReturnType<typeof useI18n>['t'], state: WatchState): JSX.Element {
  return (
    <>
      {(!state.engineLive || state.engineError) && (
        <div style={{
          padding: '10px 12px', borderRadius: 8, fontSize: 11.5, lineHeight: 1.5,
          color: 'hsla(0,75%,68%,1)', background: 'rgba(239,68,68,0.10)',
          border: '1px solid rgba(239,68,68,0.35)',
        }}>
          {state.engineError
            ? t('watchedFolders.engineError').replace('{error}', state.engineError)
            : t('watchedFolders.engineDown')}
        </div>
      )}

      {state.vaults.length === 0 && state.engineLive && (
        <div style={{ padding: 20, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
          {t('watchedFolders.empty')}
        </div>
      )}

      {state.vaults.map(v => vaultCard(t, v))}
    </>
  );
}

export function WatchedFoldersPanel({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [state, setState] = useState<WatchState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  /**
   * Which load may write.
   *
   * Refresh, and a wave reaching `completed`, can both be in flight at once;
   * without this the slower answer overwrites the fresher one and the panel
   * shows a snapshot older than the one it just replaced.
   */
  const gen = useRef(0);

  const load = useCallback(() => runLoad(gen, t, setLoading, setError, setState), [t]);

  useEffect(() => { void load(); }, [load]);

  // [WAVE] Live pass-2 progress: merge wave events into the loaded snapshot so
  // the open panel tracks x/y + rate without polling. A finished/deferred wave
  // reloads the full state (the deferred badges live on the targets).
  useEffect(() => {
    const stop = window.mnemo.docwatch.onWave((evt: IngestWaveEvent) => {
      if (evt.kind === 'completed' || evt.kind === 'deferred') {
        void load();
        return;
      }
      setState(prev => prev
        ? {
            ...prev,
            vaults: prev.vaults.map(v => v.vaultId === evt.vaultId ? { ...v, wave: evt } : v),
          }
        : prev);
    });
    return () => { stop?.(); };
  }, [load]);


  // PORTALED to body: on the canvas plane, a transformed ancestor turns
  // `position: fixed` into plane-relative placement (see CreateVaultModal).
  return createPortal(
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 12000,
        background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
          borderRadius: 14, padding: 20, width: 640, maxWidth: '92vw',
          maxHeight: '82vh', overflowY: 'auto',
          boxShadow: '0 16px 48px rgba(0,0,0,0.55)',
          display: 'flex', flexDirection: 'column', gap: 14,
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Radio size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
          <span style={{ flex: 1, fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
            {t('watchedFolders.title')}
          </span>
          <button
            onClick={() => void load()}
            style={{
              padding: '4px 12px', borderRadius: 7, cursor: 'pointer', fontSize: 11,
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >⟳ {t('watchedFolders.refresh')}</button>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 15, padding: 2 }}
          >×</button>
        </div>

        {/* 3 states: loading / error / data */}
        {loading && (
          <div style={{ padding: 24, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
            {t('watchedFolders.loading')}
          </div>
        )}
        {!loading && error && (
          <div style={{
            padding: '10px 12px', borderRadius: 8, fontSize: 12, lineHeight: 1.5,
            color: 'hsla(0,75%,68%,1)', background: 'rgba(239,68,68,0.10)',
            border: '1px solid rgba(239,68,68,0.35)', wordBreak: 'break-word',
          }}>
            {error}
          </div>
        )}
        {!loading && !error && state && stateBlock(t, state)}
      </div>
    </div>,
    document.body,
  );
}
