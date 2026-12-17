// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DreamSettings — Configure the Dream Scanner: which memory categories it bridges,
 * and (optionally) on-demand LLM interpretation of the resulting connections.
 *
 * Categories pick the dream corpus (git/mechanical never eligible; all off = paused).
 * Interpretation is OFF by default and strictly on-demand + cost-guarded (local model
 * by default, daily cap, cached). Changes take effect on the next idle scan — no restart.
 *
 * 2026-10-23, the shape of the other settings pages: the categories and the
 * interpretation side by side, and the Models card under them (which model does
 * each task of the dream, dream/DreamModelsCard). The interpretation's own
 * local/cloud buttons left for that card: one control per fact.
 *
 * 2026-12-08, UX pass: « When to dream » and « Interpretation » stack in one
 * column, the long categories list in the other, so the grid leaves no hole.
 * The paragraph under « Interpretation » left (style-cartouche §6); its one-line
 * note stays under the box.
 */
import { useEffect, useState } from 'react';
import CustomSelect from '../../ui/CustomSelect';
import type { ReactNode } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { spineDisplayName } from '../../../lib/spineColors';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { HairlineToggleVisual } from '../../ui/HairlineToggle';
import { GlyphBolt, GlyphBulb, GlyphCode, GlyphGlobe, GlyphMoon, GlyphNote, GlyphPause, GlyphSeek } from '../../ui/Glyphs';
import { SettingsLoader } from '../SettingsLoader';
import { SettingsCard } from '../SettingsCard';
import { settingsCardGrid } from '../settingsLayout';
import DreamModelsCard from './dream/DreamModelsCard';

type Categories = Record<string, boolean>;
interface InterpretConfig {
  enabled: boolean;
  model: 'local' | 'cloud';
  kinds: Record<string, boolean>;
  offer: 'surprising' | 'balanced' | 'all';
  dailyCap: number;
}

const CATEGORY_META: Record<string, { icon: ReactNode; key: string }> = {
  code:        { icon: <GlyphCode size={12} />, key: 'dreamSettings.cat.code' },
  ideas:       { icon: <GlyphBulb size={12} />, key: 'dreamSettings.cat.ideas' },
  reflections: { icon: <GlyphNote size={12} />, key: 'dreamSettings.cat.reflections' },
  social:      { icon: <GlyphGlobe size={12} />, key: 'dreamSettings.cat.social' },
};

const KIND_KEYS = ['bug', 'security', 'refactor', 'insight'] as const;

/** The automatic deep dream's cadence (dreamHandlers `autoDream`), and main's bounds for it. */
interface AutoDreamConfig { enabled: boolean; everyHours: number; idleMinutes: number }
const EVERY_HOURS_MAX = 24 * 7;
const IDLE_MINUTES_MAX = 240;

const DEFAULT_INTERPRET: InterpretConfig = {
  enabled: false, model: 'local',
  kinds: { bug: true, security: true, refactor: true, insight: false },
  offer: 'surprising', dailyCap: 20,
};

/** `patch` laid over `cfg` as main lays it (dreamHandlers `normalizeConfig`): `kinds` one kind at a time. */
function applyInterpret(cfg: InterpretConfig, patch: Partial<InterpretConfig>): InterpretConfig {
  return { ...cfg, ...patch, kinds: { ...cfg.kinds, ...patch.kinds } };
}

/** What `before` held for the fields `patch` carries: what a refused write puts back, and nothing else. */
function takeBack(before: InterpretConfig, patch: Partial<InterpretConfig>): Partial<InterpretConfig> {
  const back: Partial<InterpretConfig> = {};
  if (patch.enabled !== undefined) back.enabled = before.enabled;
  if (patch.model !== undefined) back.model = before.model;
  if (patch.offer !== undefined) back.offer = before.offer;
  if (patch.dailyCap !== undefined) back.dailyCap = before.dailyCap;
  if (patch.kinds) back.kinds = Object.fromEntries(Object.keys(patch.kinds).map(k => [k, !!before.kinds[k]]));
  return back;
}

// Rows are the click targets here, so they embed the decorative hairline
// visual (doc 59 §3.3) — the green liquid-glass toggle predates the language.

const rowStyle = (on: boolean): React.CSSProperties => ({
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
  padding: '12px 14px', borderRadius: '10px', cursor: 'pointer', textAlign: 'left', width: '100%',
  background: 'var(--bg-void)',
  border: `1px solid ${on ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
  transition: 'border-color 150ms ease-out',
});

/** The line that says Dream State itself is off, and its one button. */
const engineLineStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap',
  padding: '10px 12px', borderRadius: '8px', fontSize: '12px', lineHeight: 1.5,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--accent-warning-text)',
};
const engineButtonStyle: React.CSSProperties = {
  padding: '5px 12px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
  background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)',
};

/**
 * 2026-12-08 (UX pass): a switch and the settings that only exist while it is
 * on share ONE box, the switch on top and its fields under a hairline. They
 * used to float under the box at another indent and size, so the page read
 * as three unrelated styles of row.
 */
const groupStyle = (on: boolean): React.CSSProperties => ({
  display: 'flex', flexDirection: 'column', borderRadius: '10px',
  background: 'var(--bg-void)',
  border: `1px solid ${on ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
  transition: 'border-color 150ms ease-out',
});
/** The switch heading a group: the row look without its own border. */
const groupHeadStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
  padding: '12px 14px', cursor: 'pointer', textAlign: 'left', width: '100%',
  background: 'transparent', border: 'none',
};
/** The fields under the switch, one hairline above them. */
const groupBodyStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: '8px',
  padding: '12px 14px', borderTop: '1px solid var(--border-subtle)',
};
/** A label and its control on one line, every field of the page alike. */
const fieldRowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', minHeight: '32px',
};
const fieldLabelStyle: React.CSSProperties = { fontSize: '13px', color: 'var(--text-secondary)' };
/** Desktop density (style-cartouche §11): a field is 32 px high. */
const numberInputStyle: React.CSSProperties = {
  width: '80px', height: '32px', boxSizing: 'border-box', padding: '0 10px', borderRadius: '8px',
  fontSize: '13px', textAlign: 'right',
  background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)',
};
/** A one-line note under a block (its state or what it costs): text, never a box that looks clickable. */
const noteStyle = (warn: boolean): React.CSSProperties => ({
  display: 'flex', alignItems: 'flex-start', gap: '8px', padding: '0 2px',
  fontSize: '12px', lineHeight: 1.5, color: warn ? 'var(--accent-orange)' : 'var(--text-muted)',
});
/** Two stacks side by side: short cards in one, the long list in the other, so no card leaves a hole. */
const stackStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 };


export default function DreamSettings() {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [categories, setCategories] = useState<Categories>({});
  const [spineMap, setSpineMap] = useState<Record<string, readonly string[]>>({});
  const [interpret, setInterpret] = useState<InterpretConfig>(DEFAULT_INTERPRET);
  /** True when the config could not be read. `categories` is then still `{}`,
   *  which every category reads as OFF — and "all off" is the page's word for
   *  PAUSED. Saying the scanner is paused because a read failed is a verdict on
   *  something nobody measured, so the banner is withheld instead. */
  const [loadFailed, setLoadFailed] = useState(false);
  /**
   * 2026-11-14 (audit DREAM-1): the automatic dream (once a day, after 10 min
   * idle, by default) could only be switched off from an 11 px box of the board's
   * Dream widget, and its cadence was set nowhere. Null when the config carries
   * no `autoDream`: the card is then not drawn, never drawn with made-up values.
   */
  const [autoDream, setAutoDream] = useState<AutoDreamConfig | null>(null);
  /** The two number fields as typed, written on Enter or when the field is left. */
  const [hoursDraft, setHoursDraft] = useState('');
  const [idleDraft, setIdleDraft] = useState('');
  /**
   * 2026-11-14 (review of DREAM-1, F1): Dream State's own switch, `config.enabled`.
   * Off, nothing dreams (the scheduler stops on it, deepDreamRunner), and the
   * « When to dream » card still showed an automatic dream ON with its hours.
   * The board's widget sends people here to turn it back on, so the button
   * lives here. main wires the engine at boot: turned on, it waits for the next
   * launch ('restart'). 'unknown' when the config did not say: nothing is drawn.
   */
  const [engine, setEngine] = useState<'unknown' | 'on' | 'off' | 'restart'>('unknown');
  /** A refusal of main in words: a config main could not write is said, never its code. */
  const saveErrorText = (code: string | undefined): string => (code === 'CONFIG_WRITE_FAILED'
    ? t('dreamSettings.configWriteFailed')
    : code ?? t('common.saveFailed'));
  const [engineBusy, setEngineBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    window.mnemo.dream.getConfig()
      .then(res => {
        if (cancelled) return;
        if (res.success && res.data) {
          setCategories(res.data.config.categories);
          setSpineMap(res.data.categories);
          const enabled = res.data.config.enabled;
          // Main says what RUNS (`engineRunning`) beside what the next start
          // does (`enabled`): on in the config but not running waits for a
          // restart, whichever window turned it on (doc 169 §11.7).
          const running = res.data.engineRunning;
          if (typeof enabled === 'boolean') {
            setEngine(!enabled ? 'off' : running === false ? 'restart' : 'on');
          }
          if (res.data.config.interpret) setInterpret(res.data.config.interpret as InterpretConfig);
          const ad = res.data.config.autoDream;
          if (ad && typeof ad.enabled === 'boolean') {
            setAutoDream({ enabled: ad.enabled, everyHours: ad.everyHours, idleMinutes: ad.idleMinutes });
            setHoursDraft(String(ad.everyHours));
            setIdleDraft(String(ad.idleMinutes));
          }
        } else {
          setError(res.error ?? 'Failed to load dream config');
          setLoadFailed(true);
        }
      })
      .catch(err => { if (!cancelled) { setError(String(err)); setLoadFailed(true); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  /**
   * Writes the fields that changed, and only them. main lays a save over the
   * config it holds (dreamHandlers `normalizeConfig`): each category, each
   * interpretation field and each kind on its own. The page used to send its
   * whole copy at every switch, so a leg the Dream widget changed while this
   * page was open came back with the next category switch (review, 2026-11-14).
   * `categories` is required by the bridge's type; `{}` changes none.
   *
   * Returns whether the write landed, so the caller can put an optimistic
   * switch back: a row left ON over a config that still says OFF shows a choice
   * that was never stored, and the next visit silently disagrees with it.
   */
  const persist = async (patch: { categories: Categories; interpret?: Partial<InterpretConfig> }): Promise<boolean> => {
    setError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.dream.setConfig(patch), 'dream.setConfig');
      if (!res.success) { setError(saveErrorText(res.error)); return false; }
      return true;
    } catch (err) {
      setError(String(err));
      return false;
    }
  };

  /** One category, written alone; refused, that category alone goes back. */
  const toggleCategory = (key: string) => {
    const was = !!categories[key];
    setCategories(c => ({ ...c, [key]: !was }));
    void persist({ categories: { [key]: !was } }).then(ok => { if (!ok) setCategories(c => ({ ...c, [key]: was })); });
  };

  /** Interpretation fields, written alone; `kinds` carries only the kinds that changed. */
  const patchInterpret = (patch: Partial<InterpretConfig>) => {
    const before = interpret;
    setInterpret(i => applyInterpret(i, patch));
    void persist({ categories: {}, interpret: patch }).then(ok => { if (!ok) setInterpret(i => applyInterpret(i, takeBack(before, patch))); });
  };

  /**
   * Writes the automatic dream's fields that changed, and only them. main lays a
   * save over the CURRENT config (dreamHandlers `normalizeConfig`) and reads each
   * `autoDream` field on its own; `categories: {}` is required by the bridge's
   * type and changes no category (main applies only the booleans it receives),
   * so a category switch in flight is never overwritten from here.
   */
  const patchAutoDream = async (patch: Partial<AutoDreamConfig>): Promise<void> => {
    if (!autoDream) return;
    const before = autoDream;
    setAutoDream({ ...autoDream, ...patch });
    setError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.dream.setConfig({ categories: {}, autoDream: patch }), 'dream.setConfig');
      if (res.success) return;
      setError(saveErrorText(res.error));
    } catch (err) {
      setError(String(err));
    }
    // Refused: the card goes back to what is stored.
    setAutoDream(before);
    setHoursDraft(String(before.everyHours));
    setIdleDraft(String(before.idleMinutes));
  };

  /**
   * Turns Dream State on, that field alone (main lays it over the config it
   * holds). The page read it OFF and the app has not restarted since, so the
   * engine starts at the next launch whatever `requiresRestart` says: the
   * widget may have turned it on in between, without a restart either.
   */
  const turnEngineOn = async (): Promise<void> => {
    if (engineBusy) return;
    setEngineBusy(true);
    setError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.dream.setConfig({ categories: {}, enabled: true }), 'dream.setConfig');
      if (res.success) setEngine('restart');
      else setError(saveErrorText(res.error));
    } catch (err) {
      setError(String(err));
    } finally {
      setEngineBusy(false);
    }
  };

  /** A typed number, bounded as main bounds it; an unreadable one puts the stored value back. */
  const commitNumber = (field: 'everyHours' | 'idleMinutes', raw: string) => {
    if (!autoDream) return;
    const max = field === 'everyHours' ? EVERY_HOURS_MAX : IDLE_MINUTES_MAX;
    const n = Math.floor(Number(raw));
    const setDraft = field === 'everyHours' ? setHoursDraft : setIdleDraft;
    if (!raw.trim() || !Number.isFinite(n)) { setDraft(String(autoDream[field])); return; }
    const value = Math.max(1, Math.min(max, n));
    setDraft(String(value));
    if (value !== autoDream[field]) void patchAutoDream(field === 'everyHours' ? { everyHours: value } : { idleMinutes: value });
  };

  if (loading) {
    return <SettingsLoader label={t('dreamSettings.loading')} />;
  }

  const keys = Object.keys(spineMap).length > 0 ? Object.keys(spineMap) : Object.keys(CATEGORY_META);
  const allOff = keys.every(k => !categories[k]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <SettingsPageHeader title={t('dreamSettings.title')} subtitle={t('dreamSettings.subtitle')} />

      {error && (
        <div role="alert" style={{
          padding: '10px 12px', borderRadius: '8px',
          background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-border)',
          color: 'var(--accent-danger-text)', fontSize: '11px',
        }}>
          {error}
        </div>
      )}

      {/* Dream State itself off: every card below waits for it (F1). */}
      {!loadFailed && (engine === 'off' || engine === 'restart') && (
        <div role="status" data-testid="dream-engine" style={engineLineStyle}>
          <span>{engine === 'off' ? t('dreamSettings.engineOff') : t('dreamSettings.engineRestart')}</span>
          {engine === 'off' && (
            <button type="button" onClick={() => void turnEngineOn()} disabled={engineBusy} style={engineButtonStyle}>
              {t('dreamSettings.engineTurnOn')}
            </button>
          )}
        </div>
      )}

      <div style={settingsCardGrid}>
      <div style={stackStyle}>
      {/* ── When to dream (DREAM-1) ── */}
      {autoDream && !loadFailed && (
        <SettingsCard title={t('dreamSettings.autoTitle')}>
        <div style={groupStyle(autoDream.enabled)} data-testid="dream-auto">
          <button aria-pressed={autoDream.enabled} onClick={() => void patchAutoDream({ enabled: !autoDream.enabled })} style={groupHeadStyle}>
            <span style={{ fontSize: '13px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ color: autoDream.enabled ? 'var(--text-secondary)' : 'var(--text-muted)', display: 'inline-flex' }}><GlyphMoon size={12} /></span>
              {t('dreamSettings.autoEnable')}
            </span>
            <HairlineToggleVisual on={autoDream.enabled} />
          </button>
          {autoDream.enabled && (
            <div style={groupBodyStyle}>
              <label style={fieldRowStyle}>
                <span style={fieldLabelStyle}>{t('dreamSettings.autoEvery')}</span>
                <input
                  type="number" min={1} max={EVERY_HOURS_MAX} value={hoursDraft}
                  onChange={e => setHoursDraft(e.target.value)}
                  onBlur={e => commitNumber('everyHours', e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') commitNumber('everyHours', e.currentTarget.value); }}
                  style={numberInputStyle}
                />
              </label>
              <label style={fieldRowStyle}>
                <span style={fieldLabelStyle}>{t('dreamSettings.autoIdle')}</span>
                <input
                  type="number" min={1} max={IDLE_MINUTES_MAX} value={idleDraft}
                  onChange={e => setIdleDraft(e.target.value)}
                  onBlur={e => commitNumber('idleMinutes', e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') commitNumber('idleMinutes', e.currentTarget.value); }}
                  style={numberInputStyle}
                />
              </label>
            </div>
          )}
        </div>
        </SettingsCard>
      )}

      {/* ── Interpretation (LLM) ── */}
      <SettingsCard title={t('dreamSettings.interpret.title')}>
      <div style={groupStyle(interpret.enabled)}>
        {/* Master switch */}
        <button aria-pressed={interpret.enabled} onClick={() => patchInterpret({ enabled: !interpret.enabled })} style={groupHeadStyle}>
          <span style={{ fontSize: '13px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ color: interpret.enabled ? 'var(--text-secondary)' : 'var(--text-muted)', display: 'inline-flex' }}><GlyphBolt size={12} /></span>
            {t('dreamSettings.interpret.enable')}
          </span>
          <HairlineToggleVisual on={interpret.enabled} />
        </button>

        {interpret.enabled && (
          <div style={groupBodyStyle}>
            {/* Kinds: chosen in the app's accent, like the switches (style-cartouche §2) */}
            <div style={{ ...fieldRowStyle, flexWrap: 'wrap' }}>
              <span style={fieldLabelStyle}>{t('dreamSettings.interpret.kinds')}</span>
              <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                {KIND_KEYS.map(k => {
                  const on = !!interpret.kinds[k];
                  return (
                    <button key={k} aria-pressed={on} onClick={() => patchInterpret({ kinds: { [k]: !on } })} style={{
                      height: '28px', padding: '0 10px', borderRadius: '999px', fontSize: '12px', cursor: 'pointer',
                      background: on ? 'var(--accent-soft)' : 'transparent',
                      color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                      border: `1px solid ${on ? 'color-mix(in srgb, var(--accent) 55%, transparent)' : 'var(--border-subtle)'}`,
                    }}>
                      {t(`dreamSettings.interpret.kind_${k}` as Parameters<typeof t>[0])}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Offer threshold */}
            <div style={fieldRowStyle}>
              <span style={fieldLabelStyle}>{t('dreamSettings.interpret.offer')}</span>
              <CustomSelect
                width="200px"
                value={interpret.offer}
                onChange={v => patchInterpret({ offer: v as InterpretConfig['offer'] })}
                options={[
                  { value: 'surprising', label: t('dreamSettings.interpret.offer_surprising') },
                  { value: 'balanced',   label: t('dreamSettings.interpret.offer_balanced') },
                  { value: 'all',        label: t('dreamSettings.interpret.offer_all') },
                ]}
              />
            </div>

            {/* Daily cap */}
            <label style={fieldRowStyle}>
              <span style={fieldLabelStyle}>{t('dreamSettings.interpret.cap')}</span>
              <input
                type="number" min={0} max={500} value={interpret.dailyCap}
                onChange={e => patchInterpret({ dailyCap: Math.max(0, Math.min(500, Number(e.target.value) || 0)) })}
                style={numberInputStyle}
              />
            </label>
          </div>
        )}
      </div>

      {/* What it costs, or why it is paused: under the box, never inside the fields. */}
      <div style={noteStyle(interpret.enabled && interpret.dailyCap === 0)}>
        <span style={{ marginTop: '2px' }}>{interpret.enabled && interpret.dailyCap === 0 ? <GlyphPause size={11} /> : <GlyphSeek size={11} />}</span>
        <span>{interpret.enabled && interpret.dailyCap === 0 ? t('dreamSettings.interpret.capPaused') : t('dreamSettings.interpret.hint')}</span>
      </div>
      </SettingsCard>
      </div>

      {/* ── Corpus categories ── */}
      <SettingsCard title={t('dreamSettings.card.categories')}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {keys.map(key => {
          const meta = CATEGORY_META[key] ?? { icon: '◇', key: '' };
          const on = !!categories[key];
          // 2026-11-14 (DREAM-2): what a category covers, by the spines' names in the
          // person's language (« Carnet », « Session »), not raw ids in 10 px monospace.
          const spines = (spineMap[key] ?? []).map(id => spineDisplayName(id, t)).join(' · ');
          return (
            <button key={key} aria-pressed={on} onClick={() => toggleCategory(key)} style={rowStyle(on)}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '13px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ color: on ? 'var(--text-secondary)' : 'var(--text-muted)', display: 'inline-flex' }}>{meta.icon}</span>
                  {meta.key ? t(meta.key as Parameters<typeof t>[0]) : key}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px', lineHeight: 1.4 }}>
                  {spines}
                </div>
              </div>
              <HairlineToggleVisual on={on} />
            </button>
          );
        })}
      </div>

      {/* Withheld entirely when the config could not be read: the error card
          above already says what happened, and this banner would otherwise
          announce PAUSED off an empty `categories` nobody measured. */}
      {!loadFailed && (
        <div data-testid="dream-corpus-state" style={noteStyle(allOff)}>
          <span style={{ marginTop: '2px' }}>{allOff ? <GlyphPause size={11} /> : <GlyphMoon size={11} />}</span>
          <span>{allOff ? t('dreamSettings.paused') : t('dreamSettings.hint')}</span>
        </div>
      )}
      </SettingsCard>
      </div>

      {/* ── Which model does each task ──
          Outside the grid: a card spanning `1 / -1` keeps every auto-fit track
          alive, so on a window wide enough for three tracks the two items
          above would leave the third one empty. */}
      <DreamModelsCard
        interpretEnabled={interpret.enabled}
        onInterpretLeg={leg => { if (interpret.model !== leg) patchInterpret({ model: leg }); }}
      />
    </div>
  );
}
