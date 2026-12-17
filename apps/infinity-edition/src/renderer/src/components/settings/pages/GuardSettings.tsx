// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardSettings — Settings → Guard (doc 152).
 *
 * The page owns the round trip of the settings, the arming gesture and the
 * state lines; the calibration and the incidents are cards next door.
 *
 * What it says before anything else: the one legal sentence (tell anyone who
 * may come in), and what the Guard does NOT cover. What it offers in lot 2:
 * arming in REHEARSAL only — detection, clips and the journal, never a send.
 * Real arming comes with the photo (lot 3), after a night of rehearsal has
 * counted the false alarms (§4.5).
 *
 * 2026-10-23, the shape of the other settings pages: three tabs. Watch (how
 * it works, the calibration, the arming), Settings (the thresholds, the
 * messages) and Incidents.
 *
 * @module settings/pages/GuardSettings
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { isPrimaryShellWindow } from '../../../lib/shellWindow';
import { ShieldAlert, Radar, SlidersHorizontal, Siren, ScanFace, type LucideIcon } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { SettingsLoader } from '../SettingsLoader';
import { panelBtn } from '../panelStyles';
import { SettingsCard } from '../SettingsCard';
import { SettingsTabs, SettingsTabPanel } from '../SettingsTabs';
import { readSettingsTab, writeSettingsTab } from '../settingsLayout';
import {
  guardEngineErrorSnapshot, guardLevelSnapshot, publishGuardEngineError, publishGuardSettings, requestArm, subscribeGuardEngineError, guardSnapshot, requestDisarm, subscribeGuard, subscribeGuardLevel, withGuardDeadline,
} from '../../../lib/guard/guardState';

const fmtDb = (db: number): string => (Number.isFinite(db) ? db.toFixed(1) : '—');
import { EXIT_DELAYS_S, MARGIN_DB, MIN_ABOVE_MS, RETENTION_DAYS } from '../../../../../shared/guard/guardModel';
import GuardCalibrationCard from './guard/GuardCalibrationCard';
import GuardIncidentsCard from './guard/GuardIncidentsCard';
import GuardMessagesCard from './guard/GuardMessagesCard';
import GuardAvatarCard from './guard/GuardAvatarCard';
import GuardLockCard from './guard/GuardLockCard';
import GuardVideoCard from './guard/GuardVideoCard';
import GuardSettingsLink from './guard/GuardSettingsLink';
import { guardErrorText } from '../../../lib/guard/guardMessages';

type Load = { kind: 'loading' } | { kind: 'error'; error: string } | { kind: 'ok'; settings: GuardSettings };

const TELEGRAM_KEY: Record<GuardState['telegram'], string> = {
  ready: 'guard.telegram.ready',
  'no-assistant': 'guard.telegram.noAssistant',
  'no-bot': 'guard.telegram.noBot',
  'no-home': 'guard.telegram.noHome',
};

const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 12, color: 'var(--text-secondary)', minWidth: 0 };
const chip = (on: boolean): React.CSSProperties => ({
  ...panelBtn,
  padding: '3px 10px',
  color: on ? 'var(--text-primary)' : 'var(--text-muted)',
  borderColor: on ? 'var(--accent)' : 'var(--border-subtle)',
});

const GUARD_TABS = ['watch', 'face', 'settings', 'incidents'] as const;
type GuardTab = (typeof GUARD_TABS)[number];
const GUARD_TAB_KEY = 'mnemo:guard_settings_tab';
const GUARD_TAB_ICON: Record<GuardTab, LucideIcon> = { watch: Radar, face: ScanFace, settings: SlidersHorizontal, incidents: Siren };

/** Settings › Sentinel: what it does, calibrate, arm, the messages, the incidents. */
export default function GuardSettings() {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<GuardTab>(() => readSettingsTab(GUARD_TAB_KEY, GUARD_TABS));
  const pickTab = (next: GuardTab) => { setTab(next); writeSettingsTab(GUARD_TAB_KEY, next); };
  const state = useSyncExternalStore(subscribeGuard, guardSnapshot, guardSnapshot);
  const live = useSyncExternalStore(subscribeGuardLevel, guardLevelSnapshot, guardLevelSnapshot);
  // What the engine could not do (microphone refused at the arming…): said here.
  const engineError = useSyncExternalStore(subscribeGuardEngineError, guardEngineErrorSnapshot, guardEngineErrorSnapshot);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // What the Incidents tab lists: `undefined` until it is read, `null` when it
  // could not be read (GuardIncidentsCard says which).
  const [listed, setListed] = useState<number | null | undefined>(undefined);
  // Only the primary window's engine can report an incident still capturing
  // before the disarm (same rule as the badge): elsewhere the page shows, never pulls.
  const primary = useMemo(() => isPrimaryShellWindow(), []);

  const reload = useCallback(async () => {
    const api = window.mnemo?.guard;
    if (!api) {
      setLoad({ kind: 'error', error: 'NO_BRIDGE' });
      return;
    }
    try {
      const res = await withGuardDeadline('guard:getSettings', api.getSettings());
      setLoad(res.success && res.data ? { kind: 'ok', settings: res.data } : { kind: 'error', error: res.error ?? '—' });
      if (res.success && res.data) publishGuardSettings(res.data);
    } catch (err) {
      setLoad({ kind: 'error', error: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const save = async (next: GuardSettings): Promise<void> => {
    const api = window.mnemo?.guard;
    if (!api) return;
    setError(null);
    setLoad({ kind: 'ok', settings: next }); // optimistic; main's answer wins
    try {
      const res = await withGuardDeadline('guard:setSettings', api.setSettings(next));
      if (res.data) {
        setLoad({ kind: 'ok', settings: res.data });
        publishGuardSettings(res.data);
      }
      if (!res.success) setError(t('guard.set.saveError', { error: res.error ?? '—' }));
    } catch (err) {
      setError(t('guard.set.saveError', { error: err instanceof Error ? err.message : String(err) }));
      await reload();
    }
  };

  const arm = async (rehearsal: boolean): Promise<void> => {
    setBusy(true);
    setError(null);
    publishGuardEngineError(null);
    try {
      const res = await requestArm(rehearsal, t('guard.tg.ceiling'));
      if (!res.ok) setError(t('guard.arm.error', { error: guardErrorText(res.error, t) }));
    } finally {
      setBusy(false);
    }
  };

  const disarm = async (): Promise<void> => {
    setBusy(true);
    try {
      await requestDisarm('click');
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <SettingsPageHeader
      icon={<ShieldAlert size={18} />}
      title={t('guard.title')}
      subtitle={t('guard.intro')}
    />
  );

  if (load.kind === 'loading') return <div>{header}<SettingsLoader /></div>;
  if (load.kind === 'error') {
    return (
      <div>
        {header}
        <p role="alert" style={{ fontSize: 12, color: 'var(--accent-warning)' }}>{t('guard.loadError', { error: load.error })}</p>
        <button type="button" style={panelBtn} onClick={() => { void reload(); }}>{t('guard.retry')}</button>
      </div>
    );
  }

  const s = load.settings;
  const phase = state?.phase ?? 'disarmed';
  const active = phase !== 'disarmed';
  // 2026-11-14 (sentinel-incidents): main counts the incidents since the last
  // arming, in memory, and keeps the count after the disarm until the next
  // arming. A morning visit reopened the page on yesterday's tab with nothing
  // saying the night left incidents: the count now marks the Incidents tab and
  // the status card. There is no « unseen » notion to show instead.
  // The dot and the line also wait for the list and need it to hold one:
  // after « Delete all » they pointed at an empty list (review of the pass).
  // Since the main-side pass (doc 169 §11.7) main's count goes down too when
  // incidents are deleted, by a broadcast that may come after the list is
  // re-read. A list that could not be read leaves main's count standing.
  const incidents = state?.incidents ?? 0;
  const incidentsLine = incidents > 0 && listed !== undefined && listed !== 0
    ? t('guard.screen.incidents', { n: String(incidents) })
    : null;
  const statusLine = phase === 'exit'
    ? t('guard.status.exit')
    : phase === 'armed'
      ? t('guard.status.armed', { time: state?.since ? new Date(state.since).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }) : '—' })
      : t('guard.status.disarmed');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0, width: '100%' }}>
      {header}

      <SettingsTabs
        tabs={GUARD_TABS}
        active={tab}
        onPick={pickTab}
        idPrefix="guard"
        label={t('guard.tab.label')}
        tabLabel={id => t(`guard.tab.${id}`)}
        icons={GUARD_TAB_ICON}
        badges={incidentsLine ? { incidents: incidentsLine } : undefined}
      />

      <SettingsTabPanel idPrefix="guard" id="watch" active={tab === 'watch'}>
      <SettingsCard wide title={t('guard.how.title')}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="guard-how">
          <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-secondary)' }}>
            {(['1', '2', '3', '4', '5'] as const).map(n => <li key={n}>{t(`guard.how.${n}`)}</li>)}
          </ol>
          <p style={{ fontSize: 12, color: 'var(--text-primary)', margin: 0 }}>{t('guard.legal')}</p>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>{t('guard.limits')}</p>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>{t('guard.lockTip')}</p>
        </div>
      </SettingsCard>

      {/* Calibration first: arming needs a measured room (field 2026-10-14, a greyed
          « Armer » with the reason below it read as a dead button). */}
      <GuardCalibrationCard
        settings={s}
        disabled={active}
        onMeasured={c => { void save({ ...s, calibration: c }); }}
      />

      <SettingsCard title={t('guard.card.status')}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="guard-status">
        <div style={row}>
          <span style={{ color: 'var(--text-primary)' }}>
            {statusLine}{state?.rehearsal && active ? ` · ${t('guard.status.rehearsal')}` : ''}
          </span>
          {active ? (
            <button type="button" style={{ ...panelBtn, whiteSpace: 'nowrap' }} disabled={busy || !primary} onClick={() => { void disarm(); }} data-testid="guard-disarm">
              {t('guard.disarm')}
            </button>
          ) : s.calibration ? (
            <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button
                type="button"
                style={{ ...panelBtn, whiteSpace: 'nowrap', color: 'var(--text-primary)', borderColor: 'var(--accent)' }}
                disabled={busy}
                onClick={() => { void arm(false); }}
                data-testid="guard-arm-real"
              >
                {t('guard.arm.real')}
              </button>
              <button
                type="button"
                style={{ ...panelBtn, whiteSpace: 'nowrap' }}
                disabled={busy}
                onClick={() => { void arm(true); }}
                data-testid="guard-arm"
              >
                {t('guard.arm.rehearsal')}
              </button>
            </span>
          ) : null}
        </div>
        {incidentsLine && (
          <div style={row} data-testid="guard-status-incidents">
            <span style={{ color: 'var(--text-primary)' }}>{incidentsLine}</span>
            <button type="button" style={{ ...panelBtn, whiteSpace: 'nowrap' }} onClick={() => pickTab('incidents')}>
              {t('guard.seeIncidents')}
            </button>
          </div>
        )}
        {active && live && (
          <p style={{ fontSize: 12, color: 'var(--text-primary)', margin: 0, fontVariantNumeric: 'tabular-nums' }} data-testid="guard-meter">
            {t('guard.meter', {
              db: fmtDb(live.db), max: fmtDb(live.maxDb), ms: String(live.maxAboveMs), threshold: fmtDb(live.thresholdDb),
            })}
          </p>
        )}
        {active && live && <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>{t('guard.meterHint')}</p>}
        {!active && !s.calibration && <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>{t('guard.arm.needCalibration')}</p>}
        <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>{t('guard.arm.choice')}</p>
        <p style={{ fontSize: 12, color: state?.telegram === 'ready' ? 'var(--text-secondary)' : 'var(--accent-warning)', margin: 0 }}>
          {state ? t(TELEGRAM_KEY[state.telegram]) : '—'}
        </p>
        {/* 2026-11-14 (renvois-sans-lien): « not allowed in Settings › Gestures »
            comes with the way there, the Camera tab of that page. */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: 0 }}>
            {state ? t(state.cameraAllowed ? 'guard.camera.allowed' : 'guard.camera.refused') : '—'}
          </p>
          {state && !state.cameraAllowed && (
            <GuardSettingsLink to={{ page: 'gestures', tab: 'camera' }} label={t('nav.gestures')} testId="guard-status-open-gestures" />
          )}
        </div>
        {error && <p role="alert" style={{ fontSize: 12, color: 'var(--accent-warning)', margin: 0 }}>{error}</p>}
        {!active && engineError && (
          <p role="alert" data-testid="guard-engine-error" style={{ fontSize: 12, color: 'var(--accent-warning)', margin: 0 }}>
            {t('guard.engineStopped', { error: guardErrorText(engineError, t) })}
          </p>
        )}
      </div>
      </SettingsCard>
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="guard" id="face" active={tab === 'face'}>
      <SettingsCard title={t('guard.face.cardTitle')}>
        <GuardAvatarCard settings={s} armed={active} onSave={next => { void save(next); }} />
      </SettingsCard>
      <SettingsCard title={t('guard.video.cardTitle')}>
        {/* `null` while Sentinel's state is unread: « not allowed » is a fact main gives, never a default. */}
        <GuardVideoCard settings={s} armed={active} cameraAllowed={state ? state.cameraAllowed : null} onSave={next => { void save(next); }} />
      </SettingsCard>
      <SettingsCard title={t('guard.lock.cardTitle')}>
        <GuardLockCard settings={s} armed={active || state?.locked === true} onSave={next => { void save(next); }} />
      </SettingsCard>
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="guard" id="settings" active={tab === 'settings'}>
      <SettingsCard title={t('guard.set.title')}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

        <label style={{ ...row, flexDirection: 'column', alignItems: 'stretch' }}>
          <span>{t('guard.set.margin', { db: String(s.marginDb) })}</span>
          <span style={{ color: 'var(--text-muted)' }}>{t('guard.set.marginHint')}</span>
          <input
            type="range" min={MARGIN_DB.min} max={MARGIN_DB.max} step={1} value={s.marginDb} disabled={active}
            onChange={e => setLoad({ kind: 'ok', settings: { ...s, marginDb: Number(e.target.value) } })}
            onPointerUp={() => { void save(s); }} onKeyUp={() => { void save(s); }} onBlur={() => { void save(s); }}
          />
        </label>

        <label style={{ ...row, flexDirection: 'column', alignItems: 'stretch' }}>
          <span>{t('guard.set.minAbove', { ms: String(s.minAboveMs) })}</span>
          <span style={{ color: 'var(--text-muted)' }}>{t('guard.set.minAboveHint')}</span>
          <input
            type="range" min={MIN_ABOVE_MS.min} max={MIN_ABOVE_MS.max} step={50} value={s.minAboveMs} disabled={active}
            onChange={e => setLoad({ kind: 'ok', settings: { ...s, minAboveMs: Number(e.target.value) } })}
            onPointerUp={() => { void save(s); }} onKeyUp={() => { void save(s); }} onBlur={() => { void save(s); }}
          />
        </label>

        <div style={row}>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span>{t('guard.set.exitDelay')}</span>
            <span style={{ color: 'var(--text-muted)' }}>{t('guard.set.exitDelayHint')}</span>
          </span>
          <span style={{ display: 'flex', gap: 6 }}>
            {EXIT_DELAYS_S.map(d => (
              <button key={d} type="button" style={chip(s.exitDelayS === d)} aria-pressed={s.exitDelayS === d} disabled={active}
                onClick={() => { void save({ ...s, exitDelayS: d }); }}>
                {t('guard.set.seconds', { n: String(d) })}
              </button>
            ))}
          </span>
        </div>

        <div style={row}>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span>{t('guard.set.retention')}</span>
            <span style={{ color: 'var(--text-muted)' }}>{t('guard.set.retentionHint')}</span>
          </span>
          <span style={{ display: 'flex', gap: 6 }}>
            {RETENTION_DAYS.map(d => (
              <button key={d} type="button" style={chip(s.retentionDays === d)} aria-pressed={s.retentionDays === d}
                onClick={() => { void save({ ...s, retentionDays: d }); }}>
                {t('guard.set.days', { n: String(d) })}
              </button>
            ))}
          </span>
        </div>
      </div>

      </SettingsCard>

      <GuardMessagesCard settings={s} onSave={next => { void save(next); }} />
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="guard" id="incidents" active={tab === 'incidents'}>
      <GuardIncidentsCard refreshKey={`${state?.incidents ?? 0}-${state?.lastSend?.at ?? ''}-${phase}`} onListed={setListed} />
      </SettingsTabPanel>
    </div>
  );
}
