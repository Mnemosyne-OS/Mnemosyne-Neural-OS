// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TtsOutputSection — read-aloud voice output: pick the engine
 * (system / local neural / ElevenLabs), configure it, and test it.
 * Owns the engine choice and the test playback both engines share; each
 * engine family owns its own state in its section (ElevenLabsTtsSection,
 * LocalTtsSection). `volume` (0..1) comes from the parent so a test plays at
 * the live read-aloud volume.
 *
 * @module settings/pages/voice/TtsOutputSection
 */
import { useRef, useState } from 'react';
import {
  TTS_ENGINE_KEY, readTtsEngine, type TtsEngine,
} from '../../../widgets/chat/useTextToSpeech';
import { mirrorVoicePrefs } from '../../../widgets/chat/ttsPreferences';
import { ElevenLabsTtsSection } from './ElevenLabsTtsSection';
import { LocalTtsSection } from './LocalTtsSection';

interface TtsOutputSectionProps {
  t: (key: string) => string;
  lang?: string;
  volume: number; // 0..1
}

// ElevenLabs brand mark (the two rounded bars).
const ElevenLabsMark = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}>
    <rect x="6" y="4" width="4" height="16" rx="1.5" fill="currentColor" />
    <rect x="14" y="4" width="4" height="16" rx="1.5" fill="currentColor" />
  </svg>
);

export function TtsOutputSection({ t, lang, volume }: TtsOutputSectionProps) {
  const [ttsEngine, setTtsEngine] = useState<TtsEngine>(readTtsEngine);
  /**
   * The test playback in flight.
   *
   * `playPcmBase64` returns a handle and both test buttons used to throw it
   * away, so a voice test kept speaking after Settings closed with nothing left
   * to stop it — the Piper browser next door already keeps its handle.
   *
   * Held here because the two engine sections share it: a test on one stops
   * a test still playing on the other. LocalTtsSection stops it on unmount.
   */
  const playRef = useRef<{ stop: () => void } | null>(null);

  const changeTtsEngine = (e: TtsEngine) => { setTtsEngine(e); try { localStorage.setItem(TTS_ENGINE_KEY, e); } catch { /* ignore */ } mirrorVoicePrefs(); };

  const engineBtn = (id: TtsEngine, title: React.ReactNode, sub: string) => {
    const active = ttsEngine === id;
    return (
      <button
        onClick={() => changeTtsEngine(id)}
        style={{
          flex: '1 1 30%', padding: '12px 14px', borderRadius: '10px', cursor: 'pointer', textAlign: 'left',
          background: active ? 'var(--nav-btn-active)' : 'var(--bg-surface)',
          border: `1.5px solid ${active ? 'var(--border-focus)' : 'var(--border-subtle)'}`, color: 'var(--text-primary)',
        }}
      >
        <div style={{ fontSize: 13, fontWeight: active ? 600 : 400, display: 'flex', alignItems: 'center', gap: 7 }}>{title}</div>
        {/* 2026-11-14 (voix-texte-10px): what each engine costs (a key, a download)
            is read before choosing, 12 px and not 10. */}
        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{sub}</div>
      </button>
    );
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        {engineBtn('system', t('voice.ttsSystem'), t('voice.ttsSystemSub'))}
        {engineBtn('local', t('voice.ttsLocal'), t('voice.ttsLocalSub'))}
        {engineBtn('elevenlabs', <><ElevenLabsMark />{t('voice.ttsEleven')}</>,
          t('voice.ttsElevenSub'))}
      </div>

      {/* Both sections stay mounted whatever the pick, and only hide their
          block: their probes, migrations and mic cleanup keep one lifetime. */}
      <ElevenLabsTtsSection t={t} lang={lang} volume={volume} visible={ttsEngine === 'elevenlabs'} playRef={playRef} />
      <LocalTtsSection t={t} lang={lang} volume={volume} visible={ttsEngine === 'local'} playRef={playRef} />
    </div>
  );
}
