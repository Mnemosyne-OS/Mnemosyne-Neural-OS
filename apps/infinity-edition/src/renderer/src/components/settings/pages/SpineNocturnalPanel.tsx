// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpineNocturnalPanel — first-launch config + governed proposals inbox.
 *
 * The simple "opt in, pick a model, set the window" step Tony asked for, plus the
 * inbox where the human approves or dismisses what the night sorter proposed.
 * Approving is the only path that creates a sub-spine.
 *
 * "Run now" may name the groups with the chat's model (Tony, 2026-10-18), cloud
 * included: on a road that can cost money the first press sends nothing and
 * shows how many calls would leave; only « Send » sends them, and « Stop » ends
 * the run with what was named so far. The automatic night pass stays local.
 *
 * Handles loading / error / data states; strings via t().
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { spineDisplayName } from '../../../lib/spineColors';
import { SettingsLoader } from '../SettingsLoader';
import { panelCard as card, panelBtn as btn, panelField as field } from '../panelStyles';
import { HairlineToggle } from '../../ui/HairlineToggle';
import { NocturnalModelField } from './spine/NocturnalModelField';
import { chatRouteText, isHybridRoute, namingCostText } from './spine/nocturnalRunNowText';

/** How often a running pass is polled for its progress. Only while it runs. */
const PROGRESS_POLL_MS = 1200;

type RunNowData = NonNullable<Awaited<ReturnType<Window['mnemo']['nocturnal']['runNow']>>['data']>;
type RunConfirm = NonNullable<RunNowData['confirm']>;

export default function SpineNocturnalPanel({ onTree, onPending, embedded = false }: {
  onTree?: (tree: SpineTreeNode[]) => void;
  /** How many proposals wait, each time the inbox is read or answered: the host shows it on its tab and fold (SPINE-8). */
  onPending?: (n: number) => void;
  embedded?: boolean;
}) {
  // Inside a fold the fold draws the separation and the title.
  const frame: React.CSSProperties = embedded ? {} : { marginTop: '28px', paddingTop: '20px', borderTop: '1px solid var(--border-subtle)' };
  const { t } = useI18n();
  const onPendingRef = useRef(onPending);
  onPendingRef.current = onPending;
  const [config, setConfig] = useState<NocturnalConfig | null>(null);
  const [proposals, setProposals] = useState<SpineProposal[]>([]);
  const [status, setStatus] = useState<{ pending: number | null; lastRunAt: string | null; busy: boolean; chatRoute?: NocturnalChatRoute | null } | null>(null);
  const [running, setRunning] = useState(false);
  /** A paid run's count, shown before anything is sent. */
  const [confirm, setConfirm] = useState<RunConfirm | null>(null);
  const [progress, setProgress] = useState<{ asked: number; total: number } | null>(null);
  const [stopping, setStopping] = useState(false);
  /** What the last manual run did, as main reported it. */
  const [result, setResult] = useState<{ stopped: boolean; named: number; clusters: number; added: number; cost?: RunNowData['cost'] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadState, setLoadState] = useState<'loading' | 'error' | 'ready'>('loading');
  /** What the last button did NOT do. Every call below is an `ipcMain.handle`,
   *  which reports a refusal as `{ success: false }` and never throws — so the
   *  old `if (res.success) …` with no else turned Save, Run now, Approve and
   *  Dismiss into buttons that could do nothing and say nothing. */
  const [actionError, setActionError] = useState<string | null>(null);
  const said = (err: string | undefined): string => err?.trim() || t('common.errNoReason');

  const refresh = useCallback(async () => {
    try {
      const [cfg, props, st] = await Promise.all([
        window.mnemo.nocturnal.getConfig(),
        window.mnemo.spineStudio.proposals(),
        window.mnemo.nocturnal.status(),
      ]);
      if (!cfg.success || !cfg.data) throw new Error(cfg.error ?? 'nocturnal config unavailable');
      setConfig(cfg.data);
      if (props.success && props.data) { setProposals(props.data); onPendingRef.current?.(props.data.length); }
      if (st.success && st.data) setStatus(st.data);
      setLoadState('ready');
    } catch (err) {
      console.error('[SPINE-NOCTURNAL] refresh failed:', err);
      setLoadState('error');
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const patch = (p: Partial<NocturnalConfig>) => setConfig(c => (c ? { ...c, ...p } : c));

  const save = async () => {
    if (!config) return;
    setSaving(true);
    setActionError(null);
    try {
      const res = await window.mnemo.nocturnal.setConfig(config);
      if (res.success && res.data) setConfig(res.data);
      else setActionError(said(res.error));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally { setSaving(false); }
  };

  // Progress of the pass in flight. Polled only while a run is awaited here:
  // an idle Settings page must not keep waking the main process.
  useEffect(() => {
    if (!running) return;
    let alive = true;
    const tick = async () => {
      try {
        const st = await window.mnemo.nocturnal.status();
        if (alive && st?.success && st.data) setProgress(st.data.progress ?? null);
      } catch (err) {
        // The next tick corrects it; the run itself reports its own end.
        console.warn('[SPINE-NOCTURNAL] progress poll failed:', err);
      }
    };
    void tick();
    const id = window.setInterval(() => { void tick(); }, PROGRESS_POLL_MS);
    return () => { alive = false; window.clearInterval(id); };
  }, [running]);

  /**
   * "Run now", or « Send » with the id of the count the human just read.
   *
   * On a paid chat road the first press answers `confirm` and sends nothing:
   * the count is shown, and only the second press (with its id) sends.
   */
  const runNow = async (confirmId?: string) => {
    setRunning(true);
    setActionError(null);
    setResult(null);
    setStopping(false);
    setProgress(null);
    setConfirm(null);
    try {
      const res = await window.mnemo.nocturnal.runNow(confirmId ? { confirm: confirmId } : undefined);
      if (!res?.success || !res.data) {
        setActionError(said(res?.error));
      } else if (res.data.reason === 'confirm' && res.data.confirm) {
        setConfirm(res.data.confirm);
      } else if (res.data.reason === 'chat-route-unreadable') {
        setActionError(t('spineStudio.nocturnal.chatRouteUnreadable'));
      } else if (res.data.reason === 'ok' || res.data.reason === 'stopped') {
        setResult({
          stopped: res.data.reason === 'stopped',
          named: res.data.named ?? 0,
          clusters: res.data.clusters ?? 0,
          added: res.data.added,
          ...(res.data.cost ? { cost: res.data.cost } : {}),
        });
      }
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
      setStopping(false);
      setProgress(null);
    }
  };

  /** « Stop »: the groups named before it keep their names. */
  const stopRun = async () => {
    setStopping(true);
    try {
      const res = await window.mnemo.nocturnal.stop();
      if (!res?.success) { setActionError(said(res?.error)); setStopping(false); }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      setStopping(false);
    }
  };

  /**
   * The model for "Run now" is saved the moment it is picked: a choice that
   * waited for « Save » would let the very next press run on the old one.
   */
  const pickRunNowRoute = async (route: 'night' | 'chat') => {
    if (!config || (config.runNowRoute ?? 'night') === route) return;
    const previous = config.runNowRoute ?? 'night';
    setActionError(null);
    setConfirm(null);
    patch({ runNowRoute: route });
    try {
      const res = await window.mnemo.nocturnal.setConfig({ runNowRoute: route });
      if (res.success && res.data) patch({ runNowRoute: res.data.runNowRoute ?? 'night' });
      else { patch({ runNowRoute: previous }); setActionError(said(res.error)); }
    } catch (err) {
      patch({ runNowRoute: previous });
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  /**
   * The proposals still waiting, after an answer: the inbox, the host's tab and
   * fold, and the status line all read this one count. Review F6: the status
   * line kept the count read on opening, so one fold showed two numbers.
   */
  const pendingNow = (pending: SpineProposal[]) => {
    setProposals(pending);
    setStatus(s => (s ? { ...s, pending: pending.length } : s));
    onPendingRef.current?.(pending.length);
  };

  const approve = async (id: string) => {
    setActionError(null);
    try {
      const res = await window.mnemo.spineStudio.approveProposal(id);
      if (res.success && res.data) {
        pendingNow(res.data.pending);
        onTree?.(res.data.tree);
      } else setActionError(said(res.error));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };
  const dismiss = async (id: string) => {
    setActionError(null);
    try {
      const res = await window.mnemo.spineStudio.dismissProposal(id);
      if (res.success && res.data) {
        pendingNow(res.data.pending);
      } else setActionError(said(res.error));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  if (loadState === 'loading') {
    return (
      <div style={frame}>
        <SettingsLoader compact label={t('spineStudio.nocturnal.loading')} />
      </div>
    );
  }
  if (loadState === 'error' || !config) {
    return (
      <div style={{ ...frame, display: 'flex', alignItems: 'center', gap: '10px' }}>
        <span style={{ color: 'var(--text-muted)', fontSize: '13px' }}>{t('spineStudio.nocturnal.loadError')}</span>
        <button style={btn} onClick={() => { setLoadState('loading'); void refresh(); }}>{t('spineStudio.retry')}</button>
      </div>
    );
  }

  return (
    <div style={frame}>
      {!embedded && <h2 style={{ fontSize: '16px', fontWeight: 500, margin: '0 0 4px' }}>{t('spineStudio.nocturnal.title')}</h2>}
      <p style={{ color: 'var(--text-muted)', margin: '0 0 14px', fontSize: '13px' }}>{t('spineStudio.nocturnal.subtitle')}</p>

      {/* Config */}
      <div style={{ ...card, display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'flex-end' }}>
        <div
          onClick={() => patch({ enabled: !config.enabled })}
          style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--text-primary)', cursor: 'pointer', userSelect: 'none' }}
        >
          <HairlineToggle on={config.enabled} onToggle={() => patch({ enabled: !config.enabled })} />
          {t('spineStudio.nocturnal.enable')}
        </div>
        {/* 2026-11-14 (SPINE-10): field labels at 12 px in the secondary text colour, not 11 px muted. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)', flex: 1, minWidth: '220px' }}>
          {t('spineStudio.nocturnal.model')}
          <NocturnalModelField value={config.model} onChange={model => patch({ model })} />
        </div>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
          {t('spineStudio.nocturnal.window')}
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <input style={{ ...field, width: '52px' }} type="number" min={0} max={23} value={config.startHour} onChange={e => patch({ startHour: Number(e.target.value) })} />
            <span style={{ color: 'var(--text-muted)' }}>{t('spineStudio.nocturnal.to')}</span>
            <input style={{ ...field, width: '52px' }} type="number" min={0} max={23} value={config.endHour} onChange={e => patch({ endHour: Number(e.target.value) })} />
          </span>
        </label>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button style={btn} onClick={save} disabled={saving}>{t('spineStudio.nocturnal.save')}</button>
          <button style={btn} onClick={() => { void runNow(); }} disabled={running}>{running ? t('spineStudio.nocturnal.running') : t('spineStudio.nocturnal.runNow')}</button>
          {running && (
            <button data-testid="nocturnal-stop" style={btn} onClick={() => { void stopRun(); }} disabled={stopping}>
              {stopping ? t('spineStudio.nocturnal.stopping') : t('spineStudio.nocturnal.stop')}
            </button>
          )}
        </div>
      </div>

      {/* The model "Run now" names with. The night pass is not concerned. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', margin: '10px 2px 0', fontSize: '12px', color: 'var(--text-secondary)' }}>
        <span>{t('spineStudio.nocturnal.runNowModel')}</span>
        {(['night', 'chat'] as const).map(route => {
          const on = (config.runNowRoute ?? 'night') === route;
          return (
            <button
              key={route}
              data-testid={`nocturnal-runnow-${route}`}
              aria-pressed={on}
              disabled={running}
              onClick={() => { void pickRunNowRoute(route); }}
              style={on
                ? { ...btn, color: 'var(--accent-success-text)', background: 'var(--accent-success-bg)', borderColor: 'var(--accent-success-border)' }
                : btn}
            >
              {route === 'night' ? t('spineStudio.nocturnal.runNowNight') : t('spineStudio.nocturnal.runNowChat')}
            </button>
          );
        })}
      </div>
      <div style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '4px 2px 0' }}>
        {(config.runNowRoute ?? 'night') === 'chat' && status && (
          <>{t('spineStudio.nocturnal.runNowChatRoute', { route: chatRouteText(t, status.chatRoute) })} </>
        )}
        {t('spineStudio.nocturnal.runNowNightOnly')}
      </div>

      {confirm && (
        <div data-testid="nocturnal-confirm" style={{ ...card, marginTop: '10px', fontSize: '12.5px', color: 'var(--text-primary)' }}>
          <div>{t('spineStudio.nocturnal.confirmCalls', { calls: confirm.calls, route: chatRouteText(t, confirm.route) })}</div>
          {confirm.protectedKept > 0 && (
            <div style={{ marginTop: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
              {t('spineStudio.nocturnal.confirmProtected', { count: confirm.protectedKept })}
            </div>
          )}
          {isHybridRoute(confirm.route) && (
            <div style={{ marginTop: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>{t('spineStudio.nocturnal.confirmHybrid')}</div>
          )}
          <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
            <button data-testid="nocturnal-confirm-send" style={{ ...btn, color: 'var(--text-primary)' }} onClick={() => { void runNow(confirm.id); }}>
              {t('spineStudio.nocturnal.confirmSend')}
            </button>
            <button style={btn} onClick={() => setConfirm(null)}>{t('spineStudio.nocturnal.confirmCancel')}</button>
          </div>
        </div>
      )}

      {running && progress && (
        <div data-testid="nocturnal-progress" style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: '8px 2px 0' }}>
          {t('spineStudio.nocturnal.progress', { asked: progress.asked, total: progress.total })}
        </div>
      )}

      {result && (
        <div data-testid="nocturnal-result" style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: '8px 2px 0' }}>
          {result.stopped && <>{t('spineStudio.nocturnal.resultStopped')} </>}
          {t('spineStudio.nocturnal.result', { named: result.named, clusters: result.clusters, added: result.added })}
          {result.cost && <> · {t('spineStudio.nocturnal.cost', { cost: namingCostText(result.cost) })}</>}
        </div>
      )}

      {actionError && (
        <div
          data-testid="nocturnal-action-error"
          style={{ marginTop: '8px', fontSize: '12px', color: 'var(--accent-danger)' }}
        >
          {actionError}
        </div>
      )}

      {status && (
        <div data-testid="nocturnal-status" style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: '8px 2px 0' }}>
          {status.pending ?? '—'} {t('spineStudio.nocturnal.pending')} · {t('spineStudio.nocturnal.lastRun')}: {status.lastRunAt ? new Date(status.lastRunAt).toLocaleString() : t('spineStudio.nocturnal.never')}
        </div>
      )}

      {/* Inbox */}
      <h3 style={{ fontSize: '14px', fontWeight: 500, margin: '20px 0 10px' }}>{t('spineStudio.nocturnal.inboxTitle')}</h3>
      {proposals.length === 0 && <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>{t('spineStudio.nocturnal.inboxEmpty')}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '10px' }}>
        {proposals.map(p => (
          <div key={p.id} style={card}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginBottom: '4px' }}>
              <span style={{ fontWeight: 500, fontSize: '13px' }}>{p.label}</span>
              {/* SPINE-8: the nature by its name (« under Thought »), never its raw id (« under THOUGHT »). */}
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{t('spineStudio.nocturnal.under')} {spineDisplayName(p.parentNature, t)}</span>
              <span style={{ marginLeft: 'auto', fontSize: '12px', color: 'var(--text-muted)' }}>{p.size} {t('spineStudio.nocturnal.chronicles')}</span>
            </div>
            <div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
              <button style={{ ...btn, color: 'var(--text-primary)' }} onClick={() => approve(p.id)}>{t('spineStudio.nocturnal.approve')}</button>
              <button style={btn} onClick={() => dismiss(p.id)}>{t('spineStudio.nocturnal.dismiss')}</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
