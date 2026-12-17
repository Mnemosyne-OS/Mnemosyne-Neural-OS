// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ForgePanel — the voice studio's controls in the Avatar Studio's right column
 * (doc 181 §10): three numbered steps, Describe, Listen, Keep, each number
 * turning green when it is done (style-cartouche §6). The stage shows the
 * takes; this column says what to do next and words every refusal.
 *
 * Keeping is one click (« Use »): the take is kept under its automatic name,
 * or the one typed, and the avatar wears it at once. Under the steps, a
 * sentence to hear the voice through the real clone, and the catalogue of the
 * voices made (doc 181 §10.6).
 *
 * @module widgets/avatarStudio/ForgePanel
 */
import { useState } from 'react';
import { LANGUAGES, currentLang, useI18n, type LangCode } from '../../../i18n/useI18n';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import {
  FORGE_GROUPS, FORGE_LANGS, FORGE_PRESETS, FORGE_REGISTERS, FORGE_REGISTER_IDS, FREE_MAX, MAX_TONES, TAKES_PER_FORGE,
  canForge, keepRegister, presetOf, rollTraits, toggleTrait, type ForgeRegister,
} from './forgeTraits';
import { MadeVoices } from './MadeVoices';
import { LangFlag } from '../../ui/LangFlag';
import { autoNameOf, type VoiceForge } from './useVoiceForge';

/** The start of an automatic name: a few of the words picked, short enough for a label. */
const HINT_WORDS = 3;
const HINT_MAX = 40;

/** Main's refusal codes the panel has words for; anything else is the generic line. */
const KNOWN_ERRORS = [
  'NAME_TAKEN', 'BAD_NAME', 'TAKE_GONE', 'EMPTY_DESCRIPTION', 'LICENSE_REQUIRED', 'QWEN3_DESIGN_ABSENT',
  'ENGINE_NOT_INSTALLED', 'UNSUPPORTED_LANGUAGE', 'TIMEOUT', 'PLAYBACK_FAILED', 'QWEN3_WINDOWS_ONLY',
] as const;

function errorKey(code: string): string {
  const head = code.split(/[:\s]/)[0] ?? '';
  const known = (KNOWN_ERRORS as readonly string[]).includes(head) ? head : 'GENERIC';
  return `avatarStudio.forge.err.${known}`;
}

/** The die: a voice drawn at random inside the register shown. */
function DieIcon() {
  return (
    <svg viewBox="0 0 16 16" width={15} height={15} aria-hidden>
      <rect x="2" y="2" width="12" height="12" rx="2.5" fill="none" stroke="currentColor" strokeWidth={1.4} />
      {[[5.2, 5.2], [10.8, 5.2], [8, 8], [5.2, 10.8], [10.8, 10.8]].map(([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={1.1} fill="currentColor" />)}
    </svg>
  );
}

interface ForgePanelProps {
  forge: VoiceForge;
  /** The language the avatar's voice reads in, to start the forge in. */
  avatarLang: LangCode | null;
  /** The register the forge opens on: the avatar's kind (a person, an animal, a robot). */
  avatarKind: ForgeRegister;
  onClose: () => void;
  /** The clone name the avatar wears now, marked in the catalogue. */
  worn?: string;
  /** A voice of the catalogue picked: the avatar wears it. */
  onWear: (v: DesignedVoice) => void;
  /** A voice was removed: whoever wore it goes back to the app's voice. */
  onVoiceRemoved: (name: string) => void;
  /** Changes when a voice is kept, so the catalogue is read again. */
  version: number;
  /** Say a sentence in the avatar's voice (its clone, once it wears one), and stop it. */
  onSay: (text: string) => void;
  onStopSay: () => void;
  saying: boolean;
}

/** The forge's right column: install gate, the three steps, the test sentence, the catalogue, the words for every refusal. */
export function ForgePanel({ forge, avatarLang, avatarKind, onClose, worn, onWear, onVoiceRemoved, version, onSay, onStopSay, saying }: ForgePanelProps) {
  const { t } = useI18n();
  const [register, setRegister] = useState<ForgeRegister>(avatarKind);
  const [traits, setTraits] = useState<string[]>([]);
  const [free, setFree] = useState('');
  const [lang, setLang] = useState<LangCode>(() => {
    const start = avatarLang ?? currentLang();
    return FORGE_LANGS.includes(start) ? start : 'en';
  });
  const [label, setLabel] = useState('');
  const [sentence, setSentence] = useState(() => t('avatarStudio.forge.sayLine'));

  const busy = !!forge.run && forge.run.endedAt === null;
  const described = canForge(traits, free);
  const heard = forge.takes.length > 0;
  const chosenTake = forge.takes.find((x) => x.id === forge.chosenId && !forge.keptIds.includes(x.id)) ?? null;
  const kept = !!forge.kept;
  const tones = traits.filter((k) => k.startsWith('tone.')).length;
  // The register's groups, in its order, the tone chips limited to its tones.
  const shownGroups = FORGE_REGISTERS[register].groups.flatMap((id) => {
    const g = FORGE_GROUPS.find((x) => x.id === id);
    if (!g) return [];
    return [g.multi ? { ...g, traits: FORGE_REGISTERS[register].tones } : g];
  });
  const preset = presetOf(traits, register);

  // The words picked, in the person's language: the start of every automatic name of this run.
  const hint = (traits.length
    ? traits.map((k) => t(`avatarStudio.forge.trait.${k}`))
    : free.trim().split(/\s+/)
  ).slice(0, HINT_WORDS).join(' ').slice(0, HINT_MAX).trim();

  const use = async () => {
    if (!chosenTake) return;
    const v = await forge.use(chosenTake.id, label.trim() || undefined);
    if (v) setLabel('');
  };

  const step = (n: number, done: boolean, title: string) => (
    <div className="as-forge-step" data-done={done}>
      <span className="as-forge-num" aria-hidden>{done ? '✓' : n}</span>
      <span className="as-label">{title}</span>
    </div>
  );

  return (
    <div className="as-forge-panel" aria-label={t('avatarStudio.forge.title')}>
      <div className="as-forge-panel-head">
        <span className="as-label">✦ {t('avatarStudio.forge.title')}</span>
        <button type="button" className="as-icon-btn" onClick={onClose} aria-label={t('avatarStudio.forge.close')} title={t('avatarStudio.forge.close')}>
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>

      {forge.phase === 'checking' && <span role="status" className="as-forge-muted">…</span>}

      {forge.phase === 'noEngine' && (
        <div className="as-forge-gate">
          <span>{t('avatarStudio.forge.needEngine')}</span>
          <button type="button" onClick={() => openSettingsAt({ page: 'voice' })}>{t('avatarStudio.forge.openVoice')} ↗</button>
        </div>
      )}

      {(forge.phase === 'noModel' || forge.phase === 'installing') && (
        <div className="as-forge-gate">
          <span>{t('avatarStudio.forge.model')}</span>
          {forge.phase === 'installing' ? (
            <>
              <div className="as-forge-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(forge.installPct ?? 0)}>
                <span style={{ width: `${Math.max(2, Math.min(100, forge.installPct ?? 0))}%` }} />
              </div>
              <button type="button" onClick={forge.cancelInstall}>{t('avatarStudio.forge.cancel')}</button>
            </>
          ) : (
            <button type="button" className="as-primary" onClick={forge.install}>{t('avatarStudio.forge.install')}</button>
          )}
        </div>
      )}

      {forge.phase === 'ready' && (
        <>
          {step(1, heard, t('avatarStudio.forge.describe'))}
          <div className="as-forge-group" role="radiogroup" aria-label={t('avatarStudio.forge.register')}>
            <span className="as-forge-group-name">{t('avatarStudio.forge.register')}</span>
            <div className="as-chips as-forge-chips">
              {FORGE_REGISTER_IDS.map((r) => (
                <button
                  key={r} type="button" role="radio" aria-checked={register === r} className="as-tile" disabled={busy}
                  onClick={() => { setRegister(r); setTraits((p) => keepRegister(p, r)); }}
                >
                  {t(`avatarStudio.forge.registers.${r}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="as-forge-group" role="group" aria-label={t('avatarStudio.forge.presets')}>
            <span className="as-forge-group-name">{t('avatarStudio.forge.presets')}</span>
            <div className="as-chips as-forge-chips">
              {FORGE_PRESETS[register].map((p) => (
                <button key={p.id} type="button" aria-pressed={preset === p.id} className="as-tile" disabled={busy} onClick={() => setTraits([...p.traits])}>
                  {t(`avatarStudio.forge.preset.${p.id}`)}
                </button>
              ))}
              <button
                type="button" className="as-icon-btn" disabled={busy} onClick={() => setTraits(rollTraits(register, Math.random))}
                aria-label={t('avatarStudio.forge.roll')} title={t('avatarStudio.forge.roll')}
              >
                <DieIcon />
              </button>
            </div>
          </div>
          {shownGroups.map((g) => (
            <div key={g.id} className="as-forge-group" role="group" aria-label={t(`avatarStudio.forge.group.${g.id}`)}>
              <span className="as-forge-group-name">
                {t(`avatarStudio.forge.group.${g.id}`)}{g.multi ? ` · ${tones}/${MAX_TONES}` : ''}
              </span>
              <div className="as-chips as-forge-chips">
                {g.traits.map((id) => {
                  const key = `${g.id}.${id}`;
                  const on = traits.includes(key);
                  return (
                    <button
                      key={key} type="button" aria-pressed={on} className="as-tile"
                      disabled={busy || (g.multi && !on && tones >= MAX_TONES)}
                      onClick={() => setTraits((p) => toggleTrait(p, key))}
                    >
                      {t(`avatarStudio.forge.trait.${g.id}.${id}`)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <textarea
            value={free} maxLength={FREE_MAX} rows={2} disabled={busy}
            onChange={(e) => setFree(e.target.value)}
            placeholder={t('avatarStudio.forge.freePlaceholder')} aria-label={t('avatarStudio.forge.free')}
          />
          <div className="as-forge-group" role="radiogroup" aria-label={t('avatarStudio.forge.lang')}>
            <span className="as-forge-group-name">{t('avatarStudio.forge.lang')}</span>
            <div className="as-chips as-forge-chips">
              {FORGE_LANGS.map((code) => (
                <button key={code} type="button" role="radio" aria-checked={lang === code} className="as-tile" disabled={busy} onClick={() => setLang(code)}>
                  <LangFlag code={code} /> {LANGUAGES[code].label}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button" className="as-primary as-forge-go" disabled={!described || busy}
            onClick={() => forge.forge({ traits, free, lang }, hint)}
          >
            ✦ {t(heard ? 'avatarStudio.forge.again' : 'avatarStudio.forge.go', { n: TAKES_PER_FORGE })}
          </button>

          {step(2, !!chosenTake || kept, t('avatarStudio.forge.listen'))}
          {heard && (
            <div role="radiogroup" aria-label={t('avatarStudio.forge.takes')} className="as-forge-list">
              {forge.takes.map((take) => (
                <div key={take.id} className="as-forge-row" data-chosen={forge.chosenId === take.id} data-kept={forge.keptIds.includes(take.id)}>
                  <button
                    type="button" className="as-icon-btn"
                    aria-label={t(forge.playing === take.id ? 'avatarStudio.forge.stop' : 'avatarStudio.forge.play')}
                    onClick={() => (forge.playing === take.id ? forge.stop() : forge.play(take.id))}
                  >
                    {forge.playing === take.id ? '❚❚' : '▶'}
                  </button>
                  <button
                    type="button" role="radio" aria-checked={forge.chosenId === take.id} className="as-tile as-forge-row-pick"
                    disabled={forge.keptIds.includes(take.id)} onClick={() => forge.choose(take.id)}
                  >
                    {t('avatarStudio.forge.takeN', { n: take.n })}
                    {forge.keptIds.includes(take.id) ? ` · ✓ ${t('avatarStudio.forge.keptBadge')}` : ''}
                  </button>
                </div>
              ))}
            </div>
          )}

          {step(3, kept, t('avatarStudio.forge.keep'))}
          {chosenTake && (
            <form className="as-forge-keep" onSubmit={(e) => { e.preventDefault(); void use(); }}>
              <input
                value={label} maxLength={48} onChange={(e) => setLabel(e.target.value)}
                placeholder={autoNameOf(chosenTake) || t('avatarStudio.forge.namePlaceholder')} aria-label={t('avatarStudio.forge.name')}
              />
              <button type="submit" className="as-primary" disabled={forge.keeping}>✓ {t('avatarStudio.forge.use')}</button>
            </form>
          )}
          {kept && forge.kept && (
            <span role="status" className="as-forge-done">✓ {t('avatarStudio.forge.keptLine', { name: forge.kept.label })}</span>
          )}
          {/* Heard through the real clone, the way the avatar will speak, not the take played back. */}
          {worn && (
            <form className="as-forge-say" onSubmit={(e) => { e.preventDefault(); if (sentence.trim()) onSay(sentence.trim()); }}>
              <input
                value={sentence} maxLength={300} onChange={(e) => setSentence(e.target.value)}
                placeholder={t('avatarStudio.sayPlaceholder')} aria-label={t('avatarStudio.say')}
              />
              <button type="submit" className="as-primary" disabled={!sentence.trim() || busy}>▶ {t('avatarStudio.say')}</button>
              {saying && <button type="button" className="as-icon-btn" onClick={onStopSay} aria-label={t('avatarStudio.stop')} title={t('avatarStudio.stop')}>■</button>}
            </form>
          )}

          <span className="as-label">{t('avatarStudio.forge.mine')}</span>
          <MadeVoices worn={worn} onWear={onWear} onRemoved={onVoiceRemoved} version={version} />
        </>
      )}

      {forge.error && <span role="alert" className="as-forge-error">{t(errorKey(forge.error))}</span>}
    </div>
  );
}
