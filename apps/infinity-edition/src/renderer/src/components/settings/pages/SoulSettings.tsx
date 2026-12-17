// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SoulSettings — give the assistant a character, on top of its memory.
 *
 * ONE identity, forged once in Psyche's ritual and imported here. It is the ground the
 * assistant speaks from, and it is not something you flip between conversations — that
 * is what the cognitive lens in the chat's quick rail is for, and the page says so.
 *
 * The page also states plainly what a personality is NOT: it changes the voice, never
 * the facts. That sentence is load-bearing — a persona able to soften the answering
 * rules would undo the anti-fabrication work those rules exist for.
 *
 * @module settings/pages/SoulSettings
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { Upload, Trash2, ExternalLink } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { HairlineToggle } from '../../ui/HairlineToggle';
import { SettingsLoader } from '../SettingsLoader';
import { hint, button } from './web/webStyles';
import { SettingsCard } from '../SettingsCard';
import { settingsCardGrid } from '../settingsLayout';

const OCEAN_KEYS = ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism'] as const;

/** How long « Forget » stays armed, waiting for its second click (the house two-step). */
const ARM_MS = 4000;

export default function SoulSettings() {
  const { t } = useI18n();
  const [cfg, setCfg] = useState<SoulConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /**
   * 2026-11-14 (audit PSY-3): « Forget this personality » called `soul:clear`
   * at the first click, next to a switch with no label: someone who only wanted
   * a pause could lose a personality that only its soul.json file brings back.
   * Now the first click arms the button for ARM_MS and says so; the second forgets.
   */
  const [forgetArmed, setForgetArmed] = useState(false);
  const forgetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (forgetTimer.current) clearTimeout(forgetTimer.current); }, []);

  /**
   * A refusal code, in the user's language.
   *
   * 🪤 `t()` returns the KEY when there is no entry, so `t(k) || fallback` never
   * falls back — the old line printed `soul.err_TIMEOUT` at the user for every
   * code the locale did not cover. Comparing against the key is how
   * `lib/modelErrors` already tells "translated" from "missing".
   */
  const soulError = useCallback((code: string | undefined): string => {
    const raw = code?.trim();
    if (!raw) return t('common.errNoReason');
    const key = `soul.err_${raw}`;
    const said = t(key);
    return said === key ? raw : said;
  }, [t]);

  useEffect(() => {
    let alive = true;
    window.mnemo.soul.get()
      .then(r => { if (alive) setCfg(r?.data ?? { enabled: false, source: 'none', name: '', personaPrompt: '', personaBlock: '' }); })
      .catch(e => { if (alive) { setError(String(e)); setCfg({ enabled: false, source: 'none', name: '', personaPrompt: '', personaBlock: '' }); } });
    return () => { alive = false; };
  }, []);

  /** Import a soul.json: the file is read through the existing dialog bridge. */
  const importSoul = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      const path = await window.mnemo.dialog.selectFile([{ name: 'Soul', extensions: ['json'] }]);
      if (!path) return;
      const file = await window.mnemo.dialog.readFile(path);
      if (!file?.success || !file.content) { setError(t('soul.errReadFailed')); return; }

      const res = await window.mnemo.soul.import(file.content);
      if (res?.success && res.data) setCfg(res.data);
      // The refusal reasons are machine-readable so they can be said in the user's
      // language: "this is not a soul" and "this soul has no prompt" need different acts.
      else setError(soulError(res?.error));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, [t, soulError]);

  const setEnabled = useCallback(async (enabled: boolean) => {
    setError(null);
    const res = await window.mnemo.soul.setEnabled(enabled).catch(e => { setError(String(e)); return null; });
    if (res?.success && res.data) setCfg(res.data);
    // `soul:*` never throws; a refusal arrives as `{ success: false }`, and the
    // switch is driven by `cfg`, so without this the toggle simply sprang back
    // with no word about why.
    else if (res) setError(soulError(res.error));
  }, [soulError]);

  const forget = useCallback(async () => {
    setError(null);
    const res = await window.mnemo.soul.clear().catch(e => { setError(String(e)); return null; });
    if (res?.success && res.data) setCfg(res.data);
    else if (res) setError(soulError(res.error));
  }, [soulError]);

  const onForgetClick = () => {
    if (forgetTimer.current) clearTimeout(forgetTimer.current);
    if (!forgetArmed) {
      setForgetArmed(true);
      forgetTimer.current = setTimeout(() => setForgetArmed(false), ARM_MS);
      return;
    }
    forgetTimer.current = null;
    setForgetArmed(false);
    void forget();
  };

  if (!cfg) return <SettingsLoader label={t('common.loading')} />;

  const hasSoul = cfg.source !== 'none';
  const ocean = cfg.ocean;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <SettingsPageHeader title={t('soul.title')} subtitle={t('soul.subtitle')} />

      {error && (
        <div style={{
          padding: '10px', borderRadius: '8px', fontSize: '12px',
          background: 'color-mix(in srgb, var(--accent-red) 10%, transparent)',
          border: '1px solid var(--accent-red)', color: 'var(--accent-red)',
        }}>{error}</div>
      )}

      {/* 2026-10-23, the shape of the other settings pages: one card per block,
          side by side when they fit. */}
      <div style={settingsCardGrid}>
      {/* What a personality is, and — more importantly — what it is not. */}
      <SettingsCard title={t('soul.whatItIs')}>
        <div>
          <div style={hint}>{t('soul.whatItIsBody')}</div>
          <div style={{ ...hint, marginTop: '8px', color: 'var(--text-secondary)' }}>{t('soul.whatItIsNot')}</div>
        </div>
      </SettingsCard>

      {/* Active personality */}
      {hasSoul && (
        <SettingsCard title={t('soul.activeTitle')}>
        <div>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                {cfg.name || cfg.archetype}
                {cfg.name && cfg.archetype && (
                  <span style={{ ...hint, marginLeft: 8 }}>{cfg.archetype}</span>
                )}
              </div>
              <div style={{ ...hint, marginTop: '3px' }}>{t('soul.fromPsyche')}</div>
              {ocean && (
                <div style={{ ...hint, marginTop: '6px', fontVariantNumeric: 'tabular-nums' }}>
                  {OCEAN_KEYS.map(k => `${t(`soul.ocean_${k}`)} ${Math.round(ocean[k])}`).join(' · ')}
                </div>
              )}
            </div>
            {/* PSY-3: the switch says what it turns on; a click on the words toggles it too. */}
            <div
              onClick={() => { void setEnabled(!cfg.enabled); }}
              style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, cursor: 'pointer', userSelect: 'none' }}
            >
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{t('soul.use')}</span>
              <HairlineToggle on={cfg.enabled} onToggle={() => { void setEnabled(!cfg.enabled); }} label={t('soul.use')} />
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: '12px' }}>
            <button
              type="button"
              onClick={onForgetClick}
              style={{
                ...button, padding: '6px 12px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: 6,
                ...(forgetArmed ? { background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-text)', color: 'var(--accent-danger-text)' } : {}),
              }}
            >
              <Trash2 size={13} />
              {forgetArmed ? t('soul.forgetConfirm') : t('soul.forget')}
            </button>
            {forgetArmed && (
              <span role="status" style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{t('soul.forgetHint')}</span>
            )}
          </div>
        </div>
        </SettingsCard>
      )}

      {/* Door 1 — a soul forged in Psyche */}
      <SettingsCard title={t('soul.importTitle')}>
      <div>
        <div style={hint}>{t('soul.importBody')}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={importSoul}
            disabled={busy}
            style={{ ...button, display: 'inline-flex', alignItems: 'center', gap: 8, cursor: busy ? 'not-allowed' : 'pointer' }}
          >
            <Upload size={14} />
            {busy ? t('soul.importing') : t('soul.importButton')}
          </button>
          <a
            href="https://psyche.mnemosyne-os.io"
            target="_blank"
            rel="noreferrer"
            style={{ ...hint, display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600, color: 'var(--accent-violet)' }}
          >
            {t('soul.whatIsPsyche')}
            <ExternalLink size={11} />
          </a>
        </div>
      </div>
      </SettingsCard>

      {/* The lens is a chat control, not a setting: say where it lives. */}
      <SettingsCard title={t('soul.lensTitle')}>
        <div style={hint}>{t('soul.lensBody')}</div>
      </SettingsCard>
      </div>
    </div>
  );
}
