// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoicePanel — the Avatar Studio's Voice tab (doc 181 §3): the language the
 * avatar's voice reads in, and its voice: the app's own, the system's, a local
 * engine and one of its voices, or an ElevenLabs voice. The avatar speaks in it
 * while a desktop that wears it is shown; Settings › Voice keeps the app's own.
 *
 * On top, the voices made in the studio (doc 181 §10): the shared catalogue
 * (MadeVoices) and « Create a voice », which opens the forge on the stage.
 *
 * @module widgets/avatarStudio/VoicePanel
 */
import { useEffect, useState } from 'react';
import { useI18n, type LangCode } from '../../../i18n/useI18n';
import type { Avatar, AvatarVoice } from '../../../theme/useAvatars';
import { LOCAL_TTS_ENGINES, engineRunsHere } from '../chat/localTtsEngines';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import { MadeVoices } from './MadeVoices';
import { canDesignVoices, madeVoicePatch } from './madeVoice';
import { langChoice, voiceChoice } from './voiceLang';
import { LangPicker } from './LangPicker';
import { SpokenLangNote } from './SpokenLangNote';

const IO_TIMEOUT_MS = 15_000;
type Family = 'app' | AvatarVoice['family'];

interface VoicePanelProps {
  avatar: Avatar;
  onChange: (patch: { voice?: AvatarVoice | null; lang?: LangCode | null }) => void;
  /** Open the voice studio on the stage. */
  onForge: () => void;
  /** A designed voice was removed: whoever wore it goes back to the app's voice. */
  onVoiceRemoved: (name: string) => void;
  /** Changes when a voice is kept, so the list is read again. */
  designedVersion: number;
}

export function VoicePanel({ avatar, onChange, onForge, onVoiceRemoved, designedVersion }: VoicePanelProps) {
  const { t } = useI18n();
  const voice = avatar.voice;
  const family: Family = voice?.family ?? 'app';
  // Only the engines this computer can run: Qwen3 is Windows-only, and a tile
  // for it elsewhere picked a voice that could never speak.
  const engines = LOCAL_TTS_ENGINES.filter(e => e.available && engineRunsHere(e));
  const engine = engines.find(e => e.id === voice?.localEngine);

  // Whether the picked engine is on the disk. Picking « Local » picks Piper
  // for the person, and a Piper never downloaded spoke with the system voice
  // while this panel said nothing of it (field report, 02/11). Null while
  // unknown: an unread status is never shown as « not installed ».
  const [engineReady, setEngineReady] = useState<boolean | null>(null);
  useEffect(() => {
    setEngineReady(null);
    if (family !== 'local' || !engine) return;
    let cancelled = false;
    withIpcTimeout(window.mnemo.tts.localStatus(engine.id), 'tts:localStatus', IO_TIMEOUT_MS).then(res => {
      if (cancelled) return;
      if (!res?.success || !res.data) { console.warn(`[VoicePanel] ${engine.id} status unreadable:`, res?.error); return; }
      setEngineReady(res.data.ready);
    }).catch((err: unknown) => console.warn(`[VoicePanel] ${engine.id} status unreadable:`, err));
    return () => { cancelled = true; };
  }, [family, engine]);

  // Elsewhere than Windows the section would lead to a card that cannot install, so it is not offered at all.
  const canDesign = canDesignVoices();

  // The ElevenLabs voices of the account, asked when that family is picked (the key stays main-side).
  const [eleven, setEleven] = useState<{ state: 'idle' | 'loading' | 'error' } | { state: 'ready'; voices: Array<{ id: string; name: string }> }>({ state: 'idle' });
  useEffect(() => {
    if (family !== 'elevenlabs') return;
    let cancelled = false;
    setEleven({ state: 'loading' });
    withIpcTimeout(window.mnemo.tts.elevenVoices(), 'tts:elevenVoices', IO_TIMEOUT_MS).then(res => {
      if (cancelled) return;
      if (!res.success || !res.data) { console.warn('[VoicePanel] ElevenLabs voices unreadable:', res.error); setEleven({ state: 'error' }); return; }
      setEleven({ state: 'ready', voices: res.data });
    }).catch((err: unknown) => {
      console.warn('[VoicePanel] ElevenLabs voices unreadable:', err);
      if (!cancelled) setEleven({ state: 'error' });
    });
    return () => { cancelled = true; };
  }, [family]);

  const pickFamily = (f: Family) => onChange({
    voice: f === 'app' ? null : f === 'local' ? { family: 'local', ...(engines[0] ? { localEngine: voice?.localEngine ?? engines[0].id } : {}) } : { family: f },
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {canDesign && <section aria-label={t('avatarStudio.forge.made')} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="as-label">{t('avatarStudio.forge.made')}</span>
        <MadeVoices
          worn={voice?.clone} onWear={v => onChange(madeVoicePatch(v))} onRemoved={onVoiceRemoved}
          version={designedVersion} onCreate={onForge}
        />
      </section>}

      <section aria-label={t('avatarStudio.lang')} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="as-label">{t('avatarStudio.lang')}</span>
        <LangPicker value={avatar.lang} onPick={lang => onChange(langChoice(avatar, lang))} />
        <SpokenLangNote avatar={avatar} />
      </section>

      <section aria-label={t('avatarStudio.voice')} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="as-label">{t('avatarStudio.voice')}</span>
        <div role="radiogroup" aria-label={t('avatarStudio.voice')} className="as-tiles" style={{ gap: 6 }}>
          {(['app', 'system', 'local', 'elevenlabs'] as const).map(f => (
            <button key={f} className="as-tile" role="radio" aria-checked={family === f} onClick={() => pickFamily(f)} style={{ flexDirection: 'row' }}>
              {t(`avatarStudio.family.${f}`)}
            </button>
          ))}
        </div>
      </section>

      {family === 'local' && (
        <section aria-label={t('avatarStudio.engine')} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="as-label">{t('avatarStudio.engine')}</span>
          <div role="radiogroup" aria-label={t('avatarStudio.engine')} className="as-tiles" style={{ gap: 6 }}>
            {engines.map(e => (
              <button key={e.id} className="as-tile" role="radio" aria-checked={voice?.localEngine === e.id} onClick={() => onChange({ voice: { family: 'local', localEngine: e.id } })} style={{ flexDirection: 'row' }} title={t(e.descKey)}>
                {e.name}
              </button>
            ))}
          </div>
          {engine && engineReady === false && (
            <div role="alert" data-testid="avatar-engine-missing" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12, color: 'var(--text-secondary)' }}>
              <span>{t('avatarStudio.engineMissing', { engine: engine.name })}</span>
              <button type="button" className="as-tile" data-testid="avatar-engine-install" onClick={() => openSettingsAt({ page: 'voice', tab: 'speak' })} style={{ flexDirection: 'row' }}>
                {t('avatarStudio.engineInstall')}
              </button>
            </div>
          )}
          {engine && engine.voices.length > 0 && (
            <div role="radiogroup" aria-label={t('avatarStudio.voiceOf', { engine: engine.name })} className="as-tiles" style={{ gap: 6 }}>
              <button className="as-tile" role="radio" aria-checked={!voice?.localVoice} onClick={() => onChange({ voice: { family: 'local', localEngine: engine.id } })} style={{ flexDirection: 'row' }}>
                {t('avatarStudio.voiceForLang')}
              </button>
              {engine.voices.map(v => (
                <button key={v.id} className="as-tile" role="radio" aria-checked={voice?.localVoice === v.id} onClick={() => onChange(voiceChoice({ family: 'local', localEngine: engine.id, localVoice: v.id }))} style={{ flexDirection: 'row' }}>
                  {v.label}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {family === 'elevenlabs' && (
        <section aria-label="ElevenLabs" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {eleven.state === 'loading' && <span role="status" style={{ fontSize: 12, color: 'var(--text-muted)' }}>…</span>}
          {eleven.state === 'error' && <span role="alert" style={{ fontSize: 12, color: 'var(--accent-danger-text)' }}>{t('avatarStudio.elevenError')}</span>}
          {eleven.state === 'ready' && (
            <div role="radiogroup" aria-label="ElevenLabs" className="as-tiles" style={{ gap: 6 }}>
              <button className="as-tile" role="radio" aria-checked={!voice?.elevenVoiceId} onClick={() => onChange({ voice: { family: 'elevenlabs' } })} style={{ flexDirection: 'row' }}>
                {t('avatarStudio.appVoice')}
              </button>
              {eleven.voices.map(v => (
                <button key={v.id} className="as-tile" role="radio" aria-checked={voice?.elevenVoiceId === v.id} onClick={() => onChange({ voice: { family: 'elevenlabs', elevenVoiceId: v.id } })} style={{ flexDirection: 'row' }}>
                  {v.name}
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
