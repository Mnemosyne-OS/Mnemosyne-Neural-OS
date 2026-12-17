// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GovernanceSettings — Settings › Governance: what counts as a duplicate, the
 * folders two vaults both watch, and what may reach in from outside.
 *
 * Duplicates tab. Dev projects legitimately share countless same-named files
 * (index.html, App.tsx, configs), so the structural "same name" signal targets
 * document types only and skips a boilerplate basename list. Both are editable
 * here; saving triggers a re-scan. The semantic (cross-lingual) signal is
 * unaffected — it still surfaces the same doc in several languages. The
 * cross-vault folder overlap sits next to these rules.
 *
 * Diagnostic tab (2026-12-05, doc 284): the switch of the diagnostic port;
 * since 2026-12-07 the journal itself, the strict mode, the content inspection
 * and the listening ports too (`EgressDiagnosticCards`).
 * Access tab (2026-10-23): the devices on the local network an app may read
 * (doc 94) and the apps registered on the agent door.
 *
 * 2026-11-14 (GOV-1): the Duplicates tab opens on the door to the window where
 * duplicates are actually ruled on (« Memory health »): the rules alone left a
 * person who came to see their duplicates with nowhere to go.
 * 2026-11-14 (GOV-2): « Reset to defaults » sits on the rules card it fills,
 * not in the page header where it showed on the Access tab too; and typed rules
 * left unsaved are guarded when leaving the page (useSettingsLeaveGuard).
 */
import { useEffect, useState } from 'react';
import { ShieldCheck, FileText, Radio, type LucideIcon } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { SettingsCard } from '../SettingsCard';
import { SettingsTabs, SettingsTabPanel } from '../SettingsTabs';
import { readSettingsTab, writeSettingsTab, settingsCardGrid } from '../settingsLayout';
import { useSettingsLeaveGuard } from '../settingsLeaveGuard';
import OverlapSection from '../../governance/OverlapSection';
import LanAccessSection from './LanAccessSection';
import SdkAppsSection from './SdkAppsSection';
import EgressDiagnosticCards from './EgressDiagnosticCards';
import { SettingsLoader } from '../SettingsLoader';

const GOV_TABS = ['duplicates', 'access', 'diagnostic'] as const;
type GovTab = (typeof GOV_TABS)[number];
const GOV_TAB_KEY = 'mnemo:governance_settings_tab';
const GOV_TAB_ICON: Record<GovTab, LucideIcon> = { duplicates: FileText, access: ShieldCheck, diagnostic: Radio };

/**
 * Asks the board to open (or front) the « Memory health » window, where
 * duplicate groups are listed and ruled on. Listened to by
 * canvas/useCanvasOpenEvents; useCanvasOpenEvents.governance.test clicks the
 * button below against that listener, so the two names cannot drift apart.
 * Not exported: this module exports its component only (Fast Refresh).
 */
const OPEN_GOVERNANCE_EVENT = 'mnemo:open-governance';

type Lists = { ignoredBasenames: string[]; structuralExtensions: string[] };

/** Parse a textarea into a normalized list (split on newlines/commas/space, lower-case, dedupe). */
function parseList(text: string): string[] {
  const out = text.split(/[\n,\s]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
  return [...new Set(out)];
}

/** Same rules once normalized: order and spacing are not a change worth asking about. */
function sameRules(text: string, saved: string[]): boolean {
  const a = [...parseList(text)].sort();
  const b = [...parseList(saved.join('\n'))].sort();
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

const textareaStyle: React.CSSProperties = {
  width: '100%',
  minHeight: '140px',
  background: 'var(--bg-void, #141416)',
  border: '1px solid var(--border-subtle)',
  borderRadius: '8px',
  padding: '10px 12px',
  color: 'var(--text-primary)',
  fontSize: '12px',
  fontFamily: 'var(--font-mono, monospace)',
  lineHeight: 1.6,
  outline: 'none',
  resize: 'vertical',
};

export default function GovernanceSettings() {
  const { t } = useI18n();
  const [tab, setTab] = useState<GovTab>(() => readSettingsTab(GOV_TAB_KEY, GOV_TABS));
  const pickTab = (next: GovTab) => { setTab(next); writeSettingsTab(GOV_TAB_KEY, next); };
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [defaults, setDefaults] = useState<Lists | null>(null);
  /** What main holds, as last read or saved: the leave guard compares the fields to it (GOV-2). */
  const [baseline, setBaseline] = useState<Lists | null>(null);
  const [ignoredText, setIgnoredText] = useState('');
  const [extText, setExtText] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(0);
  /**
   * True when the config could not be read.
   *
   * 🚨 It gates SAVE, not just the wording. Both textareas start empty and
   * `save()` sends whatever they hold, so pressing Save after a failed load
   * wrote two EMPTY lists over the user's ignore rules and extension list — an
   * unreadable config being taken for an absent one, and the next write
   * erasing what nobody managed to read.
   */
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    window.mnemo.governance.getConfig()
      .then(res => {
        if (cancelled) return;
        if (res.success && res.data) {
          setDefaults(res.data.defaults);
          setBaseline(res.data.config);
          setIgnoredText(res.data.config.ignoredBasenames.join('\n'));
          setExtText(res.data.config.structuralExtensions.join('\n'));
        } else {
          // 🚨 Through `t()`, not an English literal: this sentence is what the
          // person reads when the page refuses to save, and a French screen that
          // answers "Failed to load governance config" reads as a crash report
          // rather than as the app telling them something.
          setError(res.error ?? t('governanceSettings.loadError'));
          setLoadFailed(true);
        }
      })
      .catch(err => { if (!cancelled) { setError(String(err)); setLoadFailed(true); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [t]);

  /** Save the two lists. `true` = saved: the leave guard then lets the person go (GOV-2). */
  const save = async (): Promise<boolean> => {
    /*
     * The SECOND lock, and the one no click can reach today: the button below
     * is already `disabled` on `loadFailed`, so a mutation-check on this line
     * survives — the test never gets `save()` to run at all. It stays because
     * the button is not the only thing that could ever call this (the leave
     * guard calls it too), and losing the guard would mean losing it silently.
     */
    if (loadFailed) return false;
    setSaving(true);
    setError(null);
    try {
      const res = await window.mnemo.governance.setConfig({
        ignoredBasenames: parseList(ignoredText),
        structuralExtensions: parseList(extText),
      });
      if (res.success && res.data) {
        // Reflect normalization back into the fields.
        setIgnoredText(res.data.config.ignoredBasenames.join('\n'));
        setExtText(res.data.config.structuralExtensions.join('\n'));
        setBaseline(res.data.config);
        setSavedAt(Date.now());
        return true;
      }
      setError(res.error ?? t('governanceSettings.saveError'));
      return false;
    } catch (err) {
      setError(String(err));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const resetToDefaults = () => {
    if (!defaults) return;
    setIgnoredText(defaults.ignoredBasenames.join('\n'));
    setExtText(defaults.structuralExtensions.join('\n'));
  };

  // 2026-11-14 (GOV-2): rules typed and not saved are lost to a click on
  // another page of the rail. Values compared, never a « touched » flag, and
  // never on a config that could not be read (Save is locked there).
  const dirty = baseline !== null && !loadFailed
    && (!sameRules(ignoredText, baseline.ignoredBasenames) || !sameRules(extText, baseline.structuralExtensions));
  useSettingsLeaveGuard(dirty, save);

  if (loading) {
    return <SettingsLoader label={t('governanceSettings.loading')} />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <SettingsPageHeader
        title={t('governanceSettings.title')}
        subtitle={t('governanceSettings.subtitle')}
      />

      {error && (
        <div style={{
          padding: '10px 12px', borderRadius: '8px',
          background: 'var(--accent-danger-bg, rgba(255,68,68,0.08))', border: '1px solid var(--accent-danger-border, rgba(255,68,68,0.25))',
          color: 'var(--accent-danger-text, #ff6b6b)', fontSize: '11px',
        }}>
          {error}
        </div>
      )}

      <SettingsTabs
        tabs={GOV_TABS}
        active={tab}
        onPick={pickTab}
        idPrefix="governance"
        label={t('governanceSettings.tab.label')}
        tabLabel={id => t(`governanceSettings.tab.${id}`)}
        icons={GOV_TAB_ICON}
      />

      <SettingsTabPanel idPrefix="governance" id="duplicates" active={tab === 'duplicates'}>
      {/* GOV-1: the groups themselves live in the « Memory health » window;
          this card is the door to it, ahead of the rules. */}
      <SettingsCard wide title={t('governance.sectionTitle')}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            {t('governanceSettings.hint')}
          </span>
          <button
            type="button"
            data-testid="governance-open-duplicates"
            onClick={() => window.dispatchEvent(new CustomEvent(OPEN_GOVERNANCE_EVENT))}
            style={{
              flexShrink: 0, padding: '7px 14px', borderRadius: '8px', fontSize: '12px', fontWeight: 600, cursor: 'pointer',
              background: 'var(--accent-info-bg)', border: '1px solid var(--accent-info-border)', color: 'var(--accent-info-text)',
            }}
          >
            {t('governanceSettings.openDuplicates')}
          </button>
        </div>
      </SettingsCard>

      {/* GOV-2: « Reset to defaults » fills these two fields only, so it sits
          on their card (it showed on the Access tab from the page header). */}
      <SettingsCard
        wide
        title={t('governanceSettings.card.rules')}
        aside={
          <button
            type="button"
            onClick={resetToDefaults}
            disabled={!defaults}
            data-testid="governance-reset"
            style={{
              flexShrink: 0,
              padding: '6px 12px', borderRadius: '8px', fontSize: '12px', cursor: defaults ? 'pointer' : 'default',
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
              opacity: defaults ? 1 : 0.6,
            }}
          >
            {t('governanceSettings.reset')}
          </button>
        }
      >
      <div style={settingsCardGrid}>
      {/* Structural extensions */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <p style={{ margin: 0, fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('governanceSettings.extensions')}
        </p>
        <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
          {t('governanceSettings.extensionsHint')}
        </p>
        <textarea
          value={extText}
          onChange={e => setExtText(e.target.value)}
          spellCheck={false}
          placeholder="md&#10;txt&#10;mdx"
          style={textareaStyle}
        />
      </div>

      {/* Ignored basenames */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <p style={{ margin: 0, fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('governanceSettings.ignored')}
        </p>
        <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
          {t('governanceSettings.ignoredHint')}
        </p>
        <textarea
          value={ignoredText}
          onChange={e => setIgnoredText(e.target.value)}
          spellCheck={false}
          placeholder="index.html&#10;package.json&#10;readme.md"
          style={textareaStyle}
        />
      </div>

      </div>

      {/* Actions */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <button
          onClick={() => { void save(); }}
          disabled={saving || loadFailed}
          data-testid="governance-save"
          style={{
            padding: '9px 20px', borderRadius: '8px', fontSize: '13px',
            cursor: saving || loadFailed ? 'default' : 'pointer', fontWeight: 600,
            background: 'var(--accent-info-bg)', border: '1px solid var(--accent-info-border)', color: 'var(--accent-info-text)',
            opacity: saving || loadFailed ? 0.6 : 1,
          }}
        >
          {saving ? t('governanceSettings.saving') : t('governanceSettings.save')}
        </button>
        {savedAt > 0 && !saving && (
          <span style={{ fontSize: '11px', color: 'var(--accent-green, #00e676)' }}>
            ✓ {t('governanceSettings.saved')}
          </span>
        )}
      </div>
      </SettingsCard>

      {/* Cross-vault folder overlap (de-dup of nested tracked folders) */}
      <SettingsCard wide title={t('overlap.title')}>
        <OverlapSection />
      </SettingsCard>
      </SettingsTabPanel>

      {/* Devices on the local network an app may read (doc 94). Lives here
          because this is where the user governs what things are allowed to do,
          and a grant given in a prompt has to be findable somewhere. */}
      <SettingsTabPanel idPrefix="governance" id="access" active={tab === 'access'}>
      <SettingsCard title={t('lanAccess.title')}>
        <LanAccessSection />
      </SettingsCard>
      <SettingsCard title={t('sdkApps.title')}>
        <SdkAppsSection />
      </SettingsCard>
      </SettingsTabPanel>

      {/* The diagnostic port (doc 284 lot 5): what agents may read of the
          network journal. Its own tab since 2026-12-05, so the person finds
          it from the tab bar instead of at the foot of Access. */}
      <SettingsTabPanel idPrefix="governance" id="diagnostic" active={tab === 'diagnostic'}>
      <EgressDiagnosticCards active={tab === 'diagnostic'} />
      </SettingsTabPanel>
      {/* Synaptic P2P (doc 107) sat here for one night, as "what is allowed to
          reach what". Field, 2026-09-15: "ya pas le menu" — a feature you set
          up WITH someone else needs a door they can be told to open, not a
          card at the bottom of a page about rules. It has its own page now. */}
    </div>
  );
}
