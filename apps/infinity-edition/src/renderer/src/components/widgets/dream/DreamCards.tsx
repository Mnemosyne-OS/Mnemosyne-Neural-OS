// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The cards of the Dream widget: why the engine is idle, its status and
 * settings, the deep dream, the task routing and the consolidation ledgers.
 * Each is drawn from the props DreamWidget hands it; the widget owns the
 * dashboard, the config, every state and every action.
 */
import type { Dispatch, SetStateAction } from 'react';
import { humanizeSpine, card, cardTitle, statPill, btn } from './dreamStyles';
import DreamLedgerRow from './DreamLedgerRow';
import type { useI18n } from '../../../i18n/useI18n';

type T = ReturnType<typeof useI18n>['t'];

export type Dashboard = NonNullable<Awaited<ReturnType<typeof window.mnemo.dream.getDashboard>>['data']>;
export type DreamConfig = NonNullable<Awaited<ReturnType<typeof window.mnemo.dream.getConfig>>['data']>['config'];
/** The fields this widget sets, each one alone (`autoDream` partial too). */
export type DreamConfigPatch = Pick<Parameters<typeof window.mnemo.dream.setConfig>[0], 'enabled' | 'dreamLayer' | 'autoSeal' | 'autoDream' | 'maxTopicsPerRun'>;
export type RoutePref = 'auto' | 'local' | 'cloud';
/** What one ledger row shows once opened: the consolidated synthesis and its sources. */
export type ConsolidationDetail = {
  ledger: string; model: string | null; route: string | null; gate: string | null;
  updatedAt: string; sources: Array<{ vault: string; count: number }>;
};

/** Why the engine is not up: mounting, no memory, unavailable, or turned off. */
export function DreamIdleCards({ cfg, idle, load, loading, saveCfg, setLoading, t, wakeReport }: {
  cfg: DreamConfig | null;
  idle: string | null;
  load: () => Promise<void>;
  loading: boolean;
  saveCfg: (patch: DreamConfigPatch) => Promise<void>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  t: T;
  wakeReport: boolean;
}) {
  return (
    <>
      {!loading && !wakeReport && idle === 'mounting' && (
        <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
          {t('dreamlab.loading')}
        </div>
      )}

      {/* Nothing to dream ABOUT yet. An idle state, not a loading one: no vault
          means no engine, and no amount of waiting changes that — so it says so
          and points at the surface where a vault is actually made. */}
      {!loading && !wakeReport && idle === 'no-memory' && (
        <div style={card}>
          <span style={cardTitle}>{t('dreamlab.no_memory_title')}</span>
          <span>{t('dreamlab.no_memory_hint')}</span>
        </div>
      )}

      {/* Boot finished and the engine still isn't there — a real failure, and
          the one case the human can only answer by retrying or restarting. */}
      {!loading && !wakeReport && idle === 'unavailable' && (
        <div style={card}>
          <span style={cardTitle}>{t('dreamlab.unavailable_title')}</span>
          <span>{t('dreamlab.unavailable_hint')}</span>
          <button
            style={{ ...btn, alignSelf: 'flex-start' }}
            onClick={() => { setLoading(true); void load(); }}
          >
            {t('dreamlab.refresh')}
          </button>
        </div>
      )}

      {!loading && !wakeReport && idle === 'disabled' && (
        <div style={card}>
          <span style={cardTitle}>{t('dreamlab.disabled_title')}</span>
          <span>{t('dreamlab.disabled_hint')}</span>
          {cfg && !cfg.enabled && (
            <button
              style={{ ...btn, alignSelf: 'flex-start', borderColor: 'var(--accent)', color: 'var(--accent)' }}
              onClick={() => void saveCfg({ enabled: true })}
            >
              {t('dreamlab.enable')}
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** The engine status: automatic dream, sealing, layer, topics per run, the counts, the bridges. */
export function DreamStatusCard({ cfg, dash, phaseLabel, running, saveCfg, setExplorerOpen, t }: {
  cfg: DreamConfig | null;
  dash: Dashboard;
  phaseLabel: (phase: string) => string;
  running: boolean;
  saveCfg: (patch: DreamConfigPatch) => Promise<void>;
  setExplorerOpen: Dispatch<SetStateAction<boolean>>;
  t: T;
}) {
  return (
    <>
      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={cardTitle}>{t('dreamlab.status_title')}</span>
          {cfg && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <label
                style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', cursor: 'pointer' }}
                title={t('dreamlab.auto_dream_hint').replace('{hours}', String(cfg.autoDream.everyHours))}
              >
                <input
                  type="checkbox"
                  checked={cfg.autoDream.enabled}
                  onChange={(e) => void saveCfg({ autoDream: { enabled: e.target.checked } })}
                />
                {t('dreamlab.auto_dream')}
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={cfg.autoSeal}
                  onChange={(e) => void saveCfg({ autoSeal: e.target.checked })}
                />
                {t('dreamlab.auto_seal')}
              </label>
            </div>
          )}
        </div>
        {/* A run the app died under: the automatic dream is paused until a
            human starts one by hand. Said here because the checkbox above
            still reads "on" and would otherwise look like a broken switch. */}
        {dash.interruptedRun && !running && (
          <div
            data-testid="dream-interrupted-notice"
            style={{
              padding: 8, borderRadius: 6, border: '1px solid var(--warning, #facc15)',
              color: 'var(--warning, #facc15)', fontSize: '11px',
            }}
          >
            {t('dreamlab.interrupted_notice').replace(
              '{step}',
              dash.interruptedRun.lastStep || phaseLabel(dash.interruptedRun.phase),
            )}
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
          <span style={statPill}>
            ☾ {t('dreamlab.dream_layer')}:{' '}
            {cfg ? (
              <select
                value={cfg.dreamLayer}
                onChange={(e) => void saveCfg({ dreamLayer: Number(e.target.value) })}
                style={{
                  fontSize: '11px', background: 'transparent', border: 'none',
                  color: 'var(--text-primary)', cursor: 'pointer',
                }}
              >
                {[0, 1, 2, 3, 4, 5, 6, 7, 8].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            ) : dash.dreamLayer}
          </span>
          <span style={statPill} title={t('dreamlab.topics_per_run_hint')}>
            ☾ {t('dreamlab.topics_per_run')}:{' '}
            {cfg ? (
              <select
                value={cfg.maxTopicsPerRun}
                onChange={(e) => void saveCfg({ maxTopicsPerRun: Number(e.target.value) })}
                style={{
                  fontSize: '11px', background: 'transparent', border: 'none',
                  color: 'var(--text-primary)', cursor: 'pointer',
                }}
              >
                {[4, 8, 16, 32, 64].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            ) : '—'}
          </span>
          <span style={statPill}>{t('dreamlab.ledgers')}: {dash.dreamChronicles.consolidations}</span>
          <span style={statPill}>{t('dreamlab.drafts')}: {dash.dreamChronicles.drafts}</span>
          <span style={statPill}>{t('dreamlab.leads')}: {dash.dreamChronicles.leads}</span>
          <button
            type="button"
            style={{ ...statPill, cursor: 'pointer', border: '1px solid var(--accent)' }}
            title={t('bridges.open')}
            onClick={() => setExplorerOpen(true)}
          >
            {/* No number here: this one counted the rows of ONE database, the
                explorer it opens counts pairs over all of them (doc 193 §1.2). */}
            {t('bridges.open')} ↗
          </button>
          {dash.scanner?.latestPrimeIndex && (
            <span style={statPill}>π {dash.scanner.latestPrimeIndex.primeIndex.toFixed(3)}</span>
          )}
        </div>
      </div>
    </>
  );
}

/** The deep dream: start or wake, its phase and what it did. */
export function DeepDreamCard({ dd, phaseLabel, runDeepDream, running, starting, stopDeepDream, t }: {
  dd: Dashboard['deepDream'] | null;
  phaseLabel: (phase: string) => string;
  runDeepDream: () => Promise<void>;
  running: boolean;
  starting: boolean;
  stopDeepDream: () => Promise<void>;
  t: T;
}) {
  return (
    <>
      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={cardTitle}>{t('dreamlab.deep_title')}</span>
          {running ? (
            <button style={{ ...btn, borderColor: 'var(--danger, #f87171)', color: 'var(--danger, #f87171)' }} onClick={() => void stopDeepDream()}>
              {t('dreamlab.wake_up')}
            </button>
          ) : (
            <button
              style={{ ...btn, borderColor: 'var(--accent)', color: 'var(--accent)' }}
              disabled={starting}
              onClick={() => void runDeepDream()}
            >
              {starting ? t('dreamlab.starting') : `☾ ${t('dreamlab.sleep_now')}`}
            </button>
          )}
        </div>

        {dd ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ ...statPill, borderColor: running ? 'var(--accent)' : 'var(--border-subtle)' }}>
                {running ? '● ' : ''}{phaseLabel(dd.phase)}
              </span>
              {dd.spineSort && (
                <span style={statPill}>{t('dreamlab.sorted')}: {dd.spineSort.updated}/{dd.spineSort.scanned}</span>
              )}
              {/* Read by the night but left where the person filed them (doc 161 §13). */}
              {(dd.spineSort?.declared ?? 0) > 0 && (
                <span style={statPill}>{t('dreamlab.leftDeclared').replace('{count}', String(dd.spineSort?.declared))}</span>
              )}
              {dd.consolidation && (
                <span style={statPill}>
                  {t('dreamlab.consolidated')}: {dd.consolidation.consolidated}
                  {' '}({dd.consolidation.sealed}✓ {dd.consolidation.drafts}◐)
                </span>
              )}
              {dd.bridges && (
                <span style={statPill}>{t('dreamlab.new_bridges')}: {dd.bridges.newBridges}</span>
              )}
            </div>
            {running && dd.consolidation?.currentTopic && (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                ☁ {t('dreamlab.dreaming_about')} « {humanizeSpine(dd.consolidation.currentTopic)} »
              </span>
            )}
            {/* A skipped phase is said: a cloud embedder silently meant
                no sentence vectors, night after night. */}
            {(dd.skips ?? []).map(code => (
              <span key={code} style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                {t(`dreamlab.skip.${code}`)}
              </span>
            ))}
            {dd.error && (
              <span style={{ fontSize: '11px', color: 'var(--danger, #f87171)' }}>{dd.error}</span>
            )}
            {dd.routes && (
              <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                {t('dreamlab.route_sort')}: {dd.routes.spineSort} · {t('dreamlab.route_consolidate')}: {dd.routes.consolidate}
              </span>
            )}
          </div>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>{t('dreamlab.never_ran')}</span>
        )}
      </div>
    </>
  );
}

/** Which engine runs each task (doc 54), and the local model pinned to it. */
export function DreamRoutingCard({ dash, setRoute, t, taskLabel }: {
  dash: Dashboard;
  setRoute: (taskId: string, patch: { pref?: RoutePref; localModelId?: string }) => Promise<void>;
  t: T;
  taskLabel: (id: string) => string;
}) {
  return (
    <>
      <div style={card}>
        <span style={cardTitle}>{t('dreamlab.routing_title')}</span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {dash.routing.map(r => {
            // Offer the local-model pin whenever the local leg can be taken
            // (explicit local, or auto — which may resolve local).
            const showModelPick = r.pref !== 'cloud' && dash.localModels.length > 0;
            const pinnedGone = !!r.localModelId && !dash.localModels.some(m => m.id === r.localModelId);
            return (
              <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ flex: 1, minWidth: 140, color: 'var(--text-primary)' }}>{taskLabel(r.id)}</span>
                <select
                  value={r.pref}
                  onChange={(e) => void setRoute(r.id, { pref: e.target.value as RoutePref })}
                  style={{
                    fontSize: '11px', padding: '3px 6px', borderRadius: 6,
                    background: 'var(--bg-panel, rgba(10,12,20,0.6))',
                    color: 'var(--text-primary)', border: '1px solid var(--border-subtle)',
                  }}
                >
                  <option value="auto">{t('dreamlab.route_auto')}</option>
                  <option value="local">{t('dreamlab.route_local')}</option>
                  <option value="cloud">{t('dreamlab.route_cloud')}</option>
                </select>
                {showModelPick && (
                  <select
                    value={pinnedGone ? '' : r.localModelId}
                    onChange={(e) => void setRoute(r.id, { localModelId: e.target.value })}
                    title={t('dreamlab.model_pick_hint')}
                    style={{
                      fontSize: '11px', padding: '3px 6px', borderRadius: 6, maxWidth: 180,
                      background: 'var(--bg-panel, rgba(10,12,20,0.6))',
                      color: 'var(--text-primary)', border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <option value="">{t('dreamlab.model_default')}</option>
                    {dash.localModels.map(m => (
                      <option key={m.id} value={m.id}>
                        {m.label}{m.ready ? '' : ` (${t('dreamlab.model_not_ready')})`}
                      </option>
                    ))}
                  </select>
                )}
                {pinnedGone && (
                  <span style={{ fontSize: '10px', color: 'var(--warning, #facc15)' }}>
                    {t('dreamlab.model_pin_missing')}
                  </span>
                )}
                <span style={{ ...statPill, minWidth: 130, textAlign: 'right' }}>{r.resolved}</span>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

/** The consolidation ledgers and their governance. */
export function DreamLedgersCard({ busyId, confirmRevokeId, dash, details, openId, review, setConfirmRevokeId, t, toggleDetail }: {
  busyId: number | null;
  confirmRevokeId: number | null;
  dash: Dashboard;
  details: Record<number, ConsolidationDetail | 'loading' | 'error'>;
  openId: number | null;
  review: (id: number, action: 'approve' | 'revoke' | 'reset') => Promise<void>;
  setConfirmRevokeId: Dispatch<SetStateAction<number | null>>;
  t: T;
  toggleDetail: (id: number) => Promise<void>;
}) {
  return (
    <>
      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={cardTitle}>{t('dreamlab.ledgers_title')}</span>
          <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
            {dash.counts.sealed}✓ · {dash.counts.draft}◐ · {dash.counts.revoked}✕
          </span>
        </div>

        {dash.consolidations.length === 0 && (
          <span style={{ color: 'var(--text-muted)' }}>{t('dreamlab.no_ledgers')}</span>
        )}

        {dash.consolidations.map(c => (
          <DreamLedgerRow
            key={c.id}
            c={c}
            isOpen={openId === c.id}
            detail={details[c.id]}
            busy={busyId === c.id}
            confirmingRevoke={confirmRevokeId === c.id}
            onToggleDetail={(id) => void toggleDetail(id)}
            onAskRevoke={(id) => setConfirmRevokeId(confirmRevokeId === id ? null : id)}
            onCancelRevoke={() => setConfirmRevokeId(null)}
            onReview={(id, action) => void review(id, action)}
            t={t}
          />
        ))}
      </div>
    </>
  );
}
